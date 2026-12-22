import { createFileRoute } from '@tanstack/react-router'
import { ExercisesPage } from '../../components/exercises-page'

export const Route = createFileRoute('/_dash/exercises')({
  component: () => <ExercisesPage />,
})
