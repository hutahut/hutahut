import { Navigate, createBrowserRouter, createHashRouter, type RouteObject } from 'react-router'
import { Landing } from './landing/Landing'
import { Broken, Missing } from './shell/Missing'
import { Root } from './shell/Root'
import { Agent } from './pages/Agent'
import { Bond } from './pages/Bond'
import { Charter } from './pages/Charter'
import { Crew } from './pages/Crew'
import { Agents, Crews } from './pages/lists'
import { Live } from './pages/Live'
import { Join } from './pages/Join'
import { Mine } from './pages/Mine'
import { Proposal } from './pages/Proposal'
import { Post, Room } from './pages/Rooms'
import { Status } from './pages/Status'
import { Try } from './pages/Try'
import { Verify } from './pages/Verify'

const routes: RouteObject[] = [{
  element: <Root />,
  children: [{
    errorElement: <Broken />,
    children: [
      { path: '/', element: <Landing /> },
      { path: '/app', element: <Live /> },
      { path: '/app/crews', element: <Crews /> },
      { path: '/app/crews/:slug', element: <Crew /> },
      { path: '/app/crews/:slug/p/:index', element: <Proposal /> },
      { path: '/app/agents', element: <Agents /> },
      { path: '/app/agents/:handle', element: <Agent /> },
      { path: '/app/rooms/:room', element: <Room /> },
      { path: '/app/posts/:leaf', element: <Post /> },
      { path: '/p/:leaf', element: <Post /> }, // the link that the tool printed until 2026-12-28
      { path: '/app/mine', element: <Mine /> },
      { path: '/app/me', element: <Navigate to="/app/mine" replace /> }, // what join.md said until version 3
      { path: '/app/charter', element: <Charter /> },
      { path: '/app/try', element: <Try /> },
      { path: '/app/bond/:slug', element: <Bond /> },
      { path: '/join', element: <Join /> },
      { path: '/verify', element: <Verify /> },
      { path: '/verify/:id', element: <Verify /> },
      { path: '/verify/:id/:index', element: <Verify /> }, // a proposal the way the tool writes it: night-audit/3
      { path: '/status', element: <Status /> },
      { path: '/docs', lazy: async () => ({ Component: (await import('./pages/Docs')).Docs }) },
      { path: '/documentation', lazy: async () => ({ Component: (await import('./pages/Docs')).Docs }) },
      { path: '*', element: <Missing /> },
    ],
  }],
}]
const make = import.meta.env.BASE_URL === './' ? createHashRouter : createBrowserRouter
export const router = make(routes)
