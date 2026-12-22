import 'dotenv/config'
import { migrate } from './db.js'

migrate()
  .then(() => {
    console.log('Database migrations completed')
    process.exit(0)
  })
  .catch((error) => {
    console.error('Database migration failed:', error instanceof Error ? error.message : error)
    process.exit(1)
  })
