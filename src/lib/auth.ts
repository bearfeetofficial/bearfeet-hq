import { createContext, useContext } from 'react'
import type { Member } from './types'

export const MemberContext = createContext<Member | null>(null)

/** The logged-in band member. Only use inside the private part of the app. */
export function useMe(): Member {
  const me = useContext(MemberContext)
  if (!me) throw new Error('useMe used outside the private area')
  return me
}
