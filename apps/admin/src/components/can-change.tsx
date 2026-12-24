import { createContext, type ReactNode, useContext } from 'react'

const CanChange = createContext(true)

/**
 * Whether the person signed in may change the training, food, habits and profile shown inside:
 * yes for their own and for clients they coach; an owner only looks at other coaches' clients
 * (the server refuses it too). Cards ask `useCanChange` and leave their buttons out.
 */
export function CanChangeProvider({ value, children }: { value: boolean; children: ReactNode }) {
  return <CanChange value={value}>{children}</CanChange>
}

export const useCanChange = () => useContext(CanChange)
