import { probe } from '../src/probe.js'
console.log(
  await probe({ id: 'studio-1234', deny: ['write'], name: '验证', prompt: 'Use concise answers.' }),
)
