// `draw invite` and `draw devices`: who may open Devboard from outside this Mac (app/src/server/door.ts).
const [base, command, ...rest] = process.argv.slice(2)
const call = async (path, body) => {
  const r = await fetch(
    base + path,
    body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
  )
  const reply = await r.json()
  if (!r.ok) throw new Error(reply.error)
  return reply
}
const day = at => new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
try {
  if (command === 'invite') {
    const { code, link, minutes, qr } = await call('/api/local/invite', { minutes: Number(rest[0]) || 10 })
    console.log(
      `${qr}\n\nScan this on the iPad, or open ${link}\nCode, if it asks: ${code}. One use, ${minutes} minutes.`,
    )
  } else if (rest[0] === 'rm' && rest[1]) {
    await call('/api/local/devices/rm', rest[1] === '--all' ? { all: true } : { id: rest[1] })
    console.log(
      rest[1] === '--all'
        ? 'every device is signed out and every passkey is gone; draw invite lets one in again'
        : `signed out: ${rest[1]}`,
    )
  } else if (!rest.length) {
    const { devices, passkeys } = await call('/api/local/devices')
    for (const d of devices)
      console.log(`${d.id}  ${d.device.padEnd(10)} last seen ${day(d.seen)}, in since ${day(d.since)}`)
    for (const k of passkeys) console.log(`${k.id}  passkey    made ${day(k.added)}`)
    if (!devices.length) console.log('no device is signed in; draw invite lets one in')
  } else {
    console.error('usage: draw invite [minutes] | draw devices [rm <id> | rm --all]')
    process.exit(2)
  }
} catch (e) {
  console.error(e.cause ? 'the canvas is down; run ~/.config/devboard/install.sh' : e.message)
  process.exit(1)
}
