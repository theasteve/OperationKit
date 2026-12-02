/**
 * Running work (obj 901867) — mounted at /api/sessions
 *
 *   GET /?workspace=<slug>   the signed-in person's sessions in that ONE workspace:
 *                            card workers, AI reviews, their own bot chats, and
 *                            any terminal / other-machine session in the registry.
 *
 * READ-ONLY: nothing here starts, stops or messages a session.
 *
 * THE WALL. `workspace` is required and must be ONE workspace ('all' is a 400).
 * A member asking for a workspace they do not belong to gets 403; an admin may
 * ask for any workspace that exists (404 otherwise). Everything inside is then
 * pinned to that workspace and the board's visibility rule
 * (services/sessions-introspection.ts). An agent API key and a card-browser
 * session get 403: this is a person's view.
 */
import { Router } from 'express'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { userHasWorkspace } from '../middleware/workspace.js'
import { getDb } from '../db/index.js'
import { buildSessions, type SessionsDeps } from '../services/sessions-introspection.js'
import { tmuxSessionAlive } from '../services/session-tmux.js'
import { isAgentChatRunning, listAgents, workspaceFor } from '../services/agent-chat/engine.js'

const router: Router = Router()

/** The live dependencies; a test swaps them with setSessionsDeps. */
let deps: SessionsDeps = {
  isAlive: sid => tmuxSessionAlive(sid),
  bots: () => listAgents().agents.map(a => ({ slug: a.slug, name: a.name })),
  chatWorkspace: (userId, slug) => workspaceFor(userId, slug),
  chatRunning: (userId, slug) => isAgentChatRunning(userId, slug),
}

export function setSessionsDeps(next: Partial<SessionsDeps>): void {
  deps = { ...deps, ...next }
}

router.get('/', requireAuth, (req: AuthRequest, res) => {
  if (req.authVia === 'agent_api_key' || req.authVia === 'session_token' || req.cardBrowser) {
    res.status(403).json({ error: 'Running work is read in the app by a signed-in person.' })
    return
  }
  const workspace = typeof req.query.workspace === 'string' ? req.query.workspace.trim() : ''
  if (!workspace || workspace === 'all') {
    res.status(400).json({ error: 'Pick one workspace: running work is listed one workspace at a time.' })
    return
  }
  const user = req.user!
  const db = getDb()
  if (user.role === 'admin') {
    if (!db.prepare('SELECT 1 FROM workspaces WHERE slug = ?').get(workspace)) {
      res.status(404).json({ error: `No workspace '${workspace}'` })
      return
    }
  } else if (!userHasWorkspace(user.id, workspace)) {
    res.status(403).json({ error: `No access to workspace '${workspace}'` })
    return
  }
  try {
    res.json(buildSessions(db, { id: user.id, role: user.role }, workspace, deps))
  } catch (err) {
    console.error('[sessions] list failed:', err instanceof Error ? err.message : err)
    res.status(500).json({ error: 'That did not load. Try again.' })
  }
})

export default router
