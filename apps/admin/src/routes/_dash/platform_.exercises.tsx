import { createFileRoute } from '@tanstack/react-router'
import { ExercisesPage } from '../../components/exercises-page'

/** Platform admin only (the dashboard layout sends anyone else away): the shared library. */
export const Route = createFileRoute('/_dash/platform_/exercises')({
  component: () => <ExercisesPage platform />,
})
