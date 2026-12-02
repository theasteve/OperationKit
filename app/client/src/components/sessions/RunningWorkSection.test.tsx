// @vitest-environment jsdom
/*
 * Running work (obj 901867): the Bots sidebar section that lists the person's
 * sessions in ONE workspace. Proves:
 *   - it asks the server for exactly the top bar's workspace (never 'all');
 *   - a running card and an open bot chat both render, with their status;
 *   - a row is a link to that session's existing page (card / chat);
 *   - with "All" selected it asks for ONE workspace (a picker), never a mix;
 *   - the other-machine / terminal group shows the server's honest empty note.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { RunningWorkSection } from './RunningWorkSection'

async function flush() {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve()
    await new Promise(r => setTimeout(r, 0))
    flushSync(() => {})
  }
}

const EMPTY_NOTE = 'No sessions from other machines or terminals are registered yet. This install only tracks the work it runs itself.'

function sessionsFor(ws: string) {
  return {
    workspace: ws,
    generated_at: '2026-12-02T04:00:00.000Z',
    external: { registered: 0, note: EMPTY_NOTE },
    sessions: [
      {
        key: 'card:101', kind: 'card', title: `Fix the importer (${ws})`, card_id: 101, bot_slug: null,
        state: 'running', state_label: 'Running', where: { kind: 'this_install', label: 'This install' }, href: '/o/101', last_activity_at: null,
      },
      {
        key: 'chat:ops-bot', kind: 'bot_chat', title: 'Ops Bot', card_id: null, bot_slug: 'ops-bot',
        state: 'idle', state_label: 'Idle', where: { kind: 'this_install', label: 'This install' }, href: '/chat/ops-bot', last_activity_at: null,
      },
    ],
  }
}

let calls: string[] = []
let host: HTMLElement | null = null
let root: Root | null = null

function Where() {
  const loc = useLocation()
  return <span data-testid="where">{loc.pathname}</span>
}

function mount(workspace: string): HTMLElement {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  flushSync(() =>
    root!.render(
      <MemoryRouter initialEntries={['/chat']}>
        <Routes>
          <Route path="*" element={<><RunningWorkSection workspace={workspace} /><Where /></>} />
        </Routes>
      </MemoryRouter>,
    ),
  )
  return host
}

beforeEach(() => {
  calls = []
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input)
    calls.push(url)
    if (url === '/api/workspaces') {
      return new Response(JSON.stringify([
        { slug: 'alpha', name: 'Alpha Co', archived: false },
        { slug: 'bravo', name: 'Bravo Co', archived: false },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    const m = url.match(/^\/api\/sessions\?workspace=([^&]+)$/)
    if (m) return new Response(JSON.stringify(sessionsFor(decodeURIComponent(m[1]))), { status: 200, headers: { 'Content-Type': 'application/json' } })
    return new Response('{}', { status: 404 })
  }))
})

afterEach(() => {
  flushSync(() => root?.unmount())
  host?.remove()
  host = null
  root = null
  vi.unstubAllGlobals()
})

describe('RunningWorkSection', () => {
  it('reads exactly the selected workspace and lists a running card and an open bot chat', async () => {
    const el = mount('alpha')
    await flush()
    const sessionCalls = calls.filter(c => c.startsWith('/api/sessions'))
    expect(sessionCalls.length).toBeGreaterThan(0)
    expect(sessionCalls.every(c => c === '/api/sessions?workspace=alpha')).toBe(true)

    const card = el.querySelector('[data-session-key="card:101"]')!
    expect(card).toBeTruthy()
    expect(card.getAttribute('data-state')).toBe('running')
    expect(card.textContent).toContain('Fix the importer (alpha)')
    expect(card.textContent).toContain('#101')
    expect(card.textContent).toContain('Running')
    expect(card.textContent).toContain('This install')

    const chat = el.querySelector('[data-session-key="chat:ops-bot"]')!
    expect(chat.getAttribute('data-kind')).toBe('bot_chat')
    expect(chat.textContent).toContain('Idle')

    expect(el.querySelector('[data-testid="running-work-count"]')!.textContent).toBe('1 running')
  })

  it('a row opens that session\'s existing page', async () => {
    const el = mount('alpha')
    await flush()
    const link = el.querySelector('[data-session-key="card:101"] a') as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('/o/101')
    expect((el.querySelector('[data-session-key="chat:ops-bot"] a') as HTMLAnchorElement).getAttribute('href')).toBe('/chat/ops-bot')
    flushSync(() => link.click())
    await flush()
    expect(el.querySelector('[data-testid="where"]')!.textContent).toBe('/o/101')
  })

  it('with "All" selected it shows ONE workspace at a time, chosen in a picker', async () => {
    const el = mount('all')
    await flush()
    expect(calls).not.toContain('/api/sessions?workspace=all')
    const picker = el.querySelector('select[aria-label="Workspace for running work"]') as HTMLSelectElement
    expect(picker).toBeTruthy()
    expect(picker.value).toBe('alpha')
    expect(el.textContent).toContain('Fix the importer (alpha)')

    flushSync(() => {
      picker.value = 'bravo'
      picker.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await flush()
    expect(calls[calls.length - 1]).toBe('/api/sessions?workspace=bravo')
    expect(el.textContent).toContain('Fix the importer (bravo)')
    expect(el.textContent).not.toContain('Fix the importer (alpha)')
  })

  it('shows the honest empty state for other machines and terminals', async () => {
    const el = mount('alpha')
    await flush()
    expect(el.querySelector('[data-testid="running-work-external-empty"]')!.textContent).toBe(EMPTY_NOTE)
  })

  it('collapses and remembers it', async () => {
    const el = mount('alpha')
    await flush()
    const toggle = el.querySelector('button[aria-expanded]') as HTMLButtonElement
    flushSync(() => toggle.click())
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(el.querySelector('[data-session-key="card:101"]')).toBeNull()
    await flush()
    expect(localStorage.getItem('cc-running-work-collapsed')).toBe('1')
  })
})
