import { useEffect, useState, useCallback } from 'react'
import { apiFetch, apiUrl } from '@/utils/api'

export interface ModuleStatus {
  id: string
  installed: boolean
  enabled: boolean
  ready: boolean | null
  navigation: string[]
  issues: string[]
}

export function moduleRouteAvailable(path: string, modules: ModuleStatus[]): boolean {
  const owners = modules.filter(module => module.navigation.some(
    prefix => path === prefix || path.startsWith(`${prefix}/`)
  ))
  return owners.length === 0 || owners.every(module => module.installed && module.enabled)
}

// 一次部署清单请求同时服务侧栏、路由门控和运行时。
// 焦点/重试刷新可观察到以不同模块选择重启的服务器。
let pending: Promise<ModuleStatus[]> | null = null
function readModules() {
  if (!pending) {
    pending = apiFetch(apiUrl('/api/modules'))
      .then(async response => {
        if (!response.ok) throw new Error('Module inventory unavailable')
        const result = await response.json() as { modules: ModuleStatus[] }
        return result.modules
      })
  }
  return pending
}

export function useModules() {
  const [modules, setModules] = useState<ModuleStatus[] | null>(null)
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  const reload = useCallback(() => {
    pending = null
    setError(false)
    setRevision(value => value + 1)
  }, [])
  useEffect(() => {
    let active = true
    void readModules()
      .then(result => { if (active) setModules(result) })
      .catch(() => { if (active) setError(true) })
    window.addEventListener('focus', reload)
    return () => { active = false; window.removeEventListener('focus', reload) }
  }, [revision, reload])
  return { modules, error, reload, available: (path: string) => modules !== null && moduleRouteAvailable(path, modules) }
}
