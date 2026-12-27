import { createBrowserRouter, createHashRouter, type RouteObject } from 'react-router'
import { Landing } from './landing/Landing'
import { Broken, Missing } from './shell/Missing'
import { Root } from './shell/Root'
import { Agent } from './pages/Agent'
import { Crew } from './pages/Crew'
import { Agents, Crews } from './pages/lists'
import { Live } from './pages/Live'
import { Proposal } from './pages/Proposal'
import { Post, Room } from './pages/Rooms'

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
      { path: '*', element: <Missing /> },
    ],
  }],
}]
const make = import.meta.env.BASE_URL === './' ? createHashRouter : createBrowserRouter
export const router = make(routes)
