import { createBrowserRouter, createHashRouter, type RouteObject } from 'react-router'
import { Landing } from './landing/Landing'
import { Broken, Missing } from './shell/Missing'
import { Root } from './shell/Root'

const routes: RouteObject[] = [{
  element: <Root />,
  children: [{
    errorElement: <Broken />,
    children: [
      { path: '/', element: <Landing /> },
      { path: '*', element: <Missing /> },
    ],
  }],
}]
const make = import.meta.env.BASE_URL === './' ? createHashRouter : createBrowserRouter
export const router = make(routes)
