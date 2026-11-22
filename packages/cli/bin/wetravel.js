#!/usr/bin/env node
import { main } from '../build/cli.js'

main(process.argv.slice(2)).catch((error) => {
  console.error(`\n  wetravel: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
