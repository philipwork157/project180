import { describe, expect, it } from 'vitest'
import { type KindExercise, sportOf, workoutKind } from './workout-kind'

const cardio = (name: string, section: KindExercise['section'] = 'main'): KindExercise => ({
  name,
  category: 'cardio',
  muscleGroup: 'cardio',
  section,
})
const lift = (name: string, muscleGroup: KindExercise['muscleGroup'] = 'legs'): KindExercise => ({
  name,
  category: 'strength',
  muscleGroup,
})
const stretch = (name: string): KindExercise => ({
  name,
  category: 'mobility',
  muscleGroup: 'full_body',
  section: 'cool_down',
})

describe('sportOf', () => {
  it('reads the sport from the name', () => {
    expect(sportOf('Easy Run')).toBe('run')
    expect(sportOf('Fartlek Run')).toBe('run')
    expect(sportOf('Sweet Spot Intervals (Bike)')).toBe('bike')
    expect(sportOf('Indoor Trainer Ride')).toBe('bike')
    expect(sportOf('CSS Intervals (Swim)')).toBe('swim')
    expect(sportOf('Open-Water Swim')).toBe('swim')
    expect(sportOf('Rowing Machine')).toBe('row')
    expect(sportOf('SkiErg Intervals')).toBe('row')
    expect(sportOf('Elliptical')).toBe('other')
  })
})

describe('workoutKind', () => {
  it('nothing in it yet', () => {
    expect(workoutKind([])).toBeNull()
  })

  it('one sport, warm-up and cool-down aside', () => {
    expect(workoutKind([cardio('Easy Run'), stretch('Calf Stretch')])).toBe('run')
    expect(
      workoutKind(
        [lift('Leg Swings'), cardio('Tempo Run')].map((e, i) => ({
          ...e,
          section: i === 0 ? 'warm_up' : 'main',
        })),
      ),
    ).toBe('run')
    expect(workoutKind([cardio('Sweet Spot Intervals (Bike)')])).toBe('bike')
    expect(workoutKind([cardio('Swim Drills'), cardio('Pull Buoy Swim')])).toBe('swim')
  })

  it('bike then run is a brick', () => {
    expect(workoutKind([cardio('Indoor Trainer Ride'), cardio('Brick Run (off the bike)')])).toBe(
      'brick',
    )
    expect(workoutKind([cardio('Rowing Machine'), cardio('Indoor Trainer Ride')])).toBe('endurance')
  })

  it('Hyrox by its stations or its name', () => {
    expect(
      workoutKind([
        cardio('Compromised Run'),
        lift('Sled Push', 'full_body'),
        lift('Wall Ball', 'full_body'),
      ]),
    ).toBe('hyrox')
    expect(workoutKind([cardio('Treadmill Run')], { name: 'Hyrox engine' })).toBe('hyrox')
    // The library calls it "Ski Erg".
    expect(workoutKind([cardio('Ski Erg'), cardio('Sled Push')])).toBe('hyrox')
  })

  it('real work on both sides is hybrid; a short finisher keeps it strength', () => {
    expect(workoutKind([lift('Back Squat'), lift('Romanian Deadlift'), cardio('Tempo Run')])).toBe(
      'hybrid',
    )
    expect(
      workoutKind([
        lift('Bench Press', 'chest'),
        lift('Barbell Row', 'back'),
        lift('Overhead Press', 'shoulders'),
        cardio('Rowing Machine'),
      ]),
    ).toBe('strength')
  })

  it('mobility, conditioning and strength', () => {
    expect(workoutKind([stretch('Hip Flexor Stretch'), stretch('Pigeon')])).toBe('mobility')
    expect(
      workoutKind([lift('Burpee', 'full_body'), lift('Kettlebell Swing', 'full_body')], {
        groupKinds: ['amrap'],
      }),
    ).toBe('conditioning')
    expect(workoutKind([lift('Back Squat'), lift('Leg Press')])).toBe('strength')
  })
})
