import { Activity, Team, User, Workout } from '../models/index.js';
import mongoose from 'mongoose';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Activity data is required');
  const body = input as { userId?: unknown; teamId?: unknown; type?: unknown; minutes?: unknown };
  if (
    typeof body.userId !== 'string'
    || typeof body.teamId !== 'string'
    || typeof body.type !== 'string'
    || typeof body.minutes !== 'number'
  ) throw httpError(400, 'Valid userId, teamId, type, and minutes are required');
  if (body.type.trim().length === 0) throw httpError(400, 'Activity type is required');
  if (!Number.isInteger(body.minutes) || body.minutes < 1) {
    throw httpError(400, 'Activity minutes must be a positive integer');
  }
  if (!mongoose.isValidObjectId(body.userId) || !mongoose.isValidObjectId(body.teamId)) {
    throw httpError(400, 'Invalid user or team ID');
  }

  const [user, team] = await Promise.all([
    User.findById(body.userId).lean(),
    Team.findById(body.teamId).lean(),
  ]);
  if (!user) throw httpError(404, 'User not found');
  if (!team) throw httpError(404, 'Team not found');

  const points = body.minutes;
  return Activity.create({
    user: user._id,
    team: team._id,
    type: body.type.trim(),
    minutes: body.minutes,
    points,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Team data is required');
  const body = input as { name?: unknown; mascot?: unknown; members?: unknown };
  if (typeof body.name !== 'string' || body.name.trim().length === 0) {
    throw httpError(400, 'Team name is required');
  }
  if (typeof body.mascot !== 'string' || body.mascot.trim().length === 0) {
    throw httpError(400, 'Team mascot is required');
  }

  const members = Array.isArray(body.members) ? body.members.filter((id): id is string =>
    typeof id === 'string' && mongoose.isValidObjectId(id),
  ) : [];
  const team = await Team.create({ name: body.name.trim(), mascot: body.mascot.trim(), members });
  if (members.length > 0) {
    await User.updateMany({ _id: { $in: members } }, { $set: { team: team._id } });
  }
  return team;
}

export async function getLeaderboard() {
  const [teams, activities] = await Promise.all([
    Team.find().lean(),
    Activity.find().lean(),
  ]);
  const totals = new Map<string, number>();
  for (const activity of activities) {
    const teamId = activity.team?.toString();
    if (!teamId) continue;
    totals.set(teamId, (totals.get(teamId) ?? 0) + activity.points);
  }
  return teams
    .map((team) => ({ teamName: team.name, totalPoints: totals.get(team._id.toString()) ?? 0 }))
    .sort((left, right) => right.totalPoints - left.totalPoints || left.teamName.localeCompare(right.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail.trim().toLowerCase() }).lean();
  if (!user) throw httpError(404, 'User not found');

  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const activityType = recentActivity?.type?.toLowerCase();
  const focus = activityType === 'run'
    || activityType === 'cycle'
    || activityType === 'walk'
    ? 'endurance'
    : activityType === 'strength'
      ? 'strength'
      : user.fitnessGoal;

  const matching = await Workout.find({ focus }).lean();
  const other = await Workout.find({ focus: { $ne: focus } }).lean();
  const workouts = [...matching, ...other];
  return workouts.map((workout) => ({
    ...workout,
    reason: recentActivity
      ? `Build toward ${focus} based on your recent ${recentActivity.type} activity.`
      : `Build toward ${focus} based on your fitness goal.`,
  }));
}

export { User };
