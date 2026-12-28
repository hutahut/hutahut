import { config } from './config.ts'
import { Service } from './service.ts'

const service = new Service(config())
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => { service.say(`${signal}: finishing`); void service.stop().then(() => process.exit(0)) })
process.on('unhandledRejection', (e) => service.say(`unhandled: ${(e as Error)?.stack ?? e}`))
await service.start()
