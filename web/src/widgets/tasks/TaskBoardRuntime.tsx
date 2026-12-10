import { useEffect, type ReactNode } from 'react'
import { startTaskBoardSync } from '@/utils/task-board-store'

export default function TaskBoardRuntime({ children }: { children: ReactNode }) {
  useEffect(startTaskBoardSync, [])
  return children
}
