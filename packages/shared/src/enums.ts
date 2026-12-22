// Fixed value lists shared by the database, the API and the app.

/**
 * Who someone is, stored on users.role. Defined here once; everything else uses these names and
 * the helpers below, never its own strings.
 * - platform_admin: the developer who runs the platform (Claude, costs, email). Not staff: never
 *   sees a business's people or their data, only the Platform pages. Made only with
 *   `bun run admin:create`, never from the dashboard.
 * - business_admin: runs a business (a gym, or a coach on their own: a business of one). Sees
 *   every coach and member in it, and coaches too.
 * - coach: sees themselves and the members they coach.
 * - member: uses the phone app. With a coach they're a client; without one, a user on their own
 *   (see accountKind: that comes from the coach link, so it is never stored twice).
 */
export const ROLES = ['platform_admin', 'business_admin', 'coach', 'member'] as const
export type Role = (typeof ROLES)[number]

/** The business's own people who manage members: business admins and coaches. */
export const STAFF_ROLES = ['business_admin', 'coach'] as const satisfies readonly Role[]
export type StaffRole = (typeof STAFF_ROLES)[number]

/** The names roles had before December 2026, for sign-ins cached before the rename. */
const OLD_ROLE_NAMES: Record<string, Role> = {
  owner: 'business_admin',
  admin: 'coach',
  platform: 'platform_admin',
}

/** A role from anywhere outside our types (a session, a script): unknown values are members. */
export function roleFrom(value: unknown): Role {
  if (typeof value !== 'string') return 'member'
  if ((ROLES as readonly string[]).includes(value)) return value as Role
  return OLD_ROLE_NAMES[value] ?? 'member'
}

type RoleLike = Role | string | undefined

/** Business admins and coaches: the business's own people. Never the platform admin. */
export const isStaff = (role: RoleLike): role is StaffRole =>
  (STAFF_ROLES as readonly string[]).includes(role ?? '')
export const isBusinessAdmin = (role: RoleLike): boolean => role === 'business_admin'
export const isCoach = (role: RoleLike): boolean => role === 'coach'
/** Uses the phone app: a coach's client or a user on their own (see accountKind). */
export const isMember = (role: RoleLike): boolean => role === 'member'
/** The developer: only the Platform pages in the admin, never the phone app. */
export const isPlatformAdmin = (role: RoleLike): boolean => role === 'platform_admin'
/** Who may sign in to the admin dashboard: staff and the platform admin. */
export const canUseAdmin = (role: RoleLike): boolean => isStaff(role) || isPlatformAdmin(role)

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: 'Platform admin',
  business_admin: 'Admin',
  coach: 'Coach',
  member: 'Member',
}

/**
 * The five kinds of people, for labels and for "what can this person do": a member with a coach
 * is a client, without one a user (on their own: sets their own goals and targets).
 */
export const ACCOUNT_KINDS = [
  'platform_admin',
  'business_admin',
  'coach',
  'client',
  'user',
] as const
export type AccountKind = (typeof ACCOUNT_KINDS)[number]

export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  platform_admin: 'Platform admin',
  business_admin: 'Admin',
  coach: 'Coach',
  client: 'Client',
  user: 'User',
}

export function accountKind(person: { role: RoleLike; coachId: number | null }): AccountKind {
  const role = roleFrom(person.role)
  if (role !== 'member') return role
  return person.coachId === null ? 'user' : 'client'
}

/** A member with no coach: sets their own goals, targets and habits. */
export const isOnOwn = (person: { role: RoleLike; coachId: number | null }): boolean =>
  accountKind(person) === 'user'

/** How a group of exercises in a workout is done. */
export const GROUP_KINDS = ['superset', 'circuit', 'interval', 'emom', 'amrap', 'for_time'] as const
export type GroupKind = (typeof GROUP_KINDS)[number]
export const GROUP_KIND_LABELS: Record<GroupKind, string> = {
  superset: 'Superset',
  circuit: 'Circuit',
  interval: 'Intervals',
  emom: 'EMOM',
  amrap: 'AMRAP',
  for_time: 'For time',
}

/** What kind of training an exercise is: decides filters and which targets make sense. */
export const EXERCISE_CATEGORIES = ['strength', 'cardio', 'mobility'] as const
export type ExerciseCategory = (typeof EXERCISE_CATEGORIES)[number]
export const EXERCISE_CATEGORY_LABELS: Record<ExerciseCategory, string> = {
  strength: 'Strength',
  cardio: 'Cardio',
  mobility: 'Mobility & stretching',
}

/** Where an exercise sits in a workout. Warm-up sets don't count towards volume or records. */
export const WORKOUT_SECTIONS = ['warm_up', 'main', 'cool_down'] as const
export type WorkoutSection = (typeof WORKOUT_SECTIONS)[number]
export const WORKOUT_SECTION_LABELS: Record<WorkoutSection, string> = {
  warm_up: 'Warm-up',
  main: 'Main',
  cool_down: 'Cool-down',
}

/**
 * A client's training focus (main focus plus any extra focus areas): what kind of athlete they
 * are, which decides the kind of program the coach builds. Stored as text, so the order here is
 * only the order they're shown in.
 */
export const GOALS = [
  'lose_weight',
  'build_muscle',
  'bodybuilding',
  'get_stronger',
  'powerlifting',
  'get_fitter',
  'running',
  'trail_running',
  'cycling',
  'swimming',
  'triathlon',
  'hyrox',
  'hybrid',
  'functional',
  'sport',
  'mobility',
  'eat_better',
] as const
export type Goal = (typeof GOALS)[number]
export const GOAL_LABELS: Record<Goal, string> = {
  lose_weight: 'Lose weight',
  build_muscle: 'Build muscle',
  bodybuilding: 'Bodybuilding',
  get_stronger: 'Get stronger',
  powerlifting: 'Powerlifting',
  get_fitter: 'Get fitter & healthier',
  running: 'Road running',
  trail_running: 'Trail running',
  cycling: 'Cycling',
  swimming: 'Swimming',
  triathlon: 'Triathlon',
  hyrox: 'Hyrox',
  hybrid: 'Hybrid training',
  functional: 'CrossFit & functional',
  sport: 'Sport-specific',
  mobility: 'Mobility & flexibility',
  eat_better: 'Eat better',
}

/** Focus areas where heart rate, pace and power matter: the profile asks for those numbers. */
export const ENDURANCE_GOALS: readonly Goal[] = [
  'running',
  'trail_running',
  'cycling',
  'swimming',
  'triathlon',
  'hyrox',
  'hybrid',
]

/**
 * The one race or competition a client is working towards. Timed ones also take a goal time
 * and their current best (PB).
 */
export const RACE_KINDS = [
  '5k',
  '10k',
  'half_marathon',
  'marathon',
  'ultra',
  'trail_race',
  'sprint_tri',
  'olympic_tri',
  'half_ironman',
  'ironman',
  'hyrox',
  'cycling_race',
  'swim_race',
  'bodybuilding_show',
  'powerlifting_meet',
  'other',
] as const
export type RaceKind = (typeof RACE_KINDS)[number]
export const RACE_KIND_LABELS: Record<RaceKind, string> = {
  '5k': '5 km',
  '10k': '10 km',
  half_marathon: 'Half marathon',
  marathon: 'Marathon',
  ultra: 'Ultra marathon',
  trail_race: 'Trail race',
  sprint_tri: 'Sprint triathlon',
  olympic_tri: 'Olympic triathlon',
  half_ironman: 'Half Ironman (70.3)',
  ironman: 'Ironman',
  hyrox: 'Hyrox',
  cycling_race: 'Cycling race',
  swim_race: 'Swim race',
  bodybuilding_show: 'Bodybuilding show',
  powerlifting_meet: 'Powerlifting meet',
  other: 'Something else',
}
/** Races judged on the clock (not on stage or on a total). */
export const TIMED_RACES: readonly RaceKind[] = RACE_KINDS.filter(
  (k) => k !== 'bodybuilding_show' && k !== 'powerlifting_meet',
)
/** Fixed race distances in metres, so a goal time can be shown as a pace per km. */
export const RACE_DISTANCE_M: Partial<Record<RaceKind, number>> = {
  '5k': 5000,
  '10k': 10000,
  half_marathon: 21097.5,
  marathon: 42195,
}

/**
 * What a client wants their body to do: what the check-in report measures them against (am I
 * eating below maintenance to lose fat?). Separate from their training focus (GOALS).
 */
export const BODY_GOALS = [
  'lose_fat',
  'maintain',
  'gain_weight',
  'build_muscle',
  'get_stronger',
  'recomp',
] as const
export type BodyGoal = (typeof BODY_GOALS)[number]
export const BODY_GOAL_LABELS: Record<BodyGoal, string> = {
  lose_fat: 'Lose fat',
  maintain: 'Maintain weight',
  gain_weight: 'Gain weight',
  build_muscle: 'Build muscle',
  get_stronger: 'Get stronger',
  recomp: 'Recomp (lose fat, keep muscle)',
}
/** The pace (kg a week) each body goal suggests for the calorie calculator. */
export const BODY_GOAL_PACE: Record<BodyGoal, number> = {
  lose_fat: -0.5,
  maintain: 0,
  gain_weight: 0.25,
  build_muscle: 0.25,
  get_stronger: 0,
  recomp: 0,
}

export const EXPERIENCE_LEVELS = ['beginner', 'intermediate', 'advanced'] as const
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number]
export const EXPERIENCE_LABELS: Record<ExperienceLevel, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
}

export const TRAINING_PLACES = ['gym', 'home', 'outdoors'] as const
export type TrainingPlace = (typeof TRAINING_PLACES)[number]
export const TRAINING_PLACE_LABELS: Record<TrainingPlace, string> = {
  gym: 'Gym',
  home: 'Home',
  outdoors: 'Outdoors',
}

export const SEXES = ['female', 'male'] as const
export type Sex = (typeof SEXES)[number]

export const WEIGHT_UNITS = ['kg', 'lb'] as const
export type WeightUnit = (typeof WEIGHT_UNITS)[number]

export const MUSCLE_GROUPS = [
  'legs',
  'glutes',
  'chest',
  'back',
  'shoulders',
  'arms',
  'core',
  'pelvic_floor',
  'full_body',
  'cardio',
] as const
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number]

export const EQUIPMENT = [
  'barbell',
  'dumbbell',
  'machine',
  'cable',
  'bodyweight',
  'band',
  'kettlebell',
  'other',
] as const
export type Equipment = (typeof EQUIPMENT)[number]

/** Decides which inputs a set row shows. */
/** weight_distance: a sled, carry or sandbag walked for metres with a load (Hyrox stations). */
export const TRACKING_TYPES = [
  'weight_reps',
  'reps',
  'time',
  'distance_time',
  'weight_distance',
] as const
export type TrackingType = (typeof TRACKING_TYPES)[number]

/** scheduled = queued to take over from the current program on its start date. */
export const ENROLLMENT_STATUS = ['active', 'scheduled', 'completed', 'cancelled'] as const
export type EnrollmentStatus = (typeof ENROLLMENT_STATUS)[number]

/**
 * abandoned = stopped early (sets were logged; they stay, but it doesn't count as done);
 * cancelled = started by accident or closed with nothing logged: hidden from the client's
 * history, still shown to their coach.
 */
export const SESSION_STATUS = ['in_progress', 'completed', 'abandoned', 'cancelled'] as const
export type SessionStatus = (typeof SESSION_STATUS)[number]

/** A coach's reaction to a client's workout or one exercise in it. */
export const FEEDBACK_KINDS = ['like', 'comment'] as const
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]

export const MUSCLE_GROUP_LABELS: Record<MuscleGroup, string> = {
  legs: 'Legs',
  glutes: 'Glutes',
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  arms: 'Arms',
  core: 'Core',
  pelvic_floor: 'Pelvic floor',
  full_body: 'Full body',
  cardio: 'Cardio',
}

export const EQUIPMENT_LABELS: Record<Equipment, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  machine: 'Machine',
  cable: 'Cable',
  bodyweight: 'Bodyweight',
  band: 'Band',
  kettlebell: 'Kettlebell',
  other: 'Other',
}

export const TRACKING_TYPE_LABELS: Record<TrackingType, string> = {
  weight_reps: 'Weight × reps',
  reps: 'Reps only',
  time: 'Time',
  distance_time: 'Distance + time',
  weight_distance: 'Weight + distance',
}

/**
 * Heart-rate training zones (percent of maximum heart rate) with the "talk test", so people
 * without a heart-rate monitor can still tell which zone they're in.
 */
export const HR_ZONES: Record<1 | 2 | 3 | 4 | 5, { name: string; percent: string; feel: string }> =
  {
    1: { name: 'Very easy', percent: '50–60%', feel: 'Recovery pace. You could chat all day.' },
    2: {
      name: 'Easy',
      percent: '60–70%',
      feel: 'Comfortable and steady. You can still hold a conversation. Builds endurance.',
    },
    3: {
      name: 'Moderate',
      percent: '70–80%',
      feel: 'Breathing harder. You can speak in short sentences.',
    },
    4: { name: 'Hard', percent: '80–90%', feel: 'Tough to keep up. Only a few words at a time.' },
    5: { name: 'Max', percent: '90–100%', feel: 'All-out effort for short bursts. No talking.' },
  }

export function hrZone(zone: number | null | undefined) {
  return zone && zone >= 1 && zone <= 5 ? HR_ZONES[zone as 1 | 2 | 3 | 4 | 5] : null
}

/**
 * How active someone is in everyday life, NOT counting workouts: those are added to each day's
 * calories from what they log (the MyFitnessPal way), so they're never counted twice.
 */
export const ACTIVITY_LEVELS = ['sedentary', 'light', 'active', 'very_active'] as const
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number]
export const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: 'Mostly sitting (desk job)',
  light: 'On their feet some of the day',
  active: 'On their feet most of the day',
  very_active: 'Physical job (builder, farm)',
}
