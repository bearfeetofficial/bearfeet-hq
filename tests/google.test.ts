import { describe, expect, it } from 'vitest'
import { buildReply, gmailLink, messageText, parseSender } from '../src/lib/gmailApi'
import { gigWindow } from '../src/lib/calendarApi'

describe('gmail', () => {
  it('builds a threaded UTF-8 reply', () => {
    const raw = Buffer.from(buildReply({ to: 'a@b.c\r\nBcc: x@y.z', subject: 'Café optreden', body: 'Hé\nhallo', messageId: '<2@x>', references: '<1@x>' }), 'base64url').toString()
    const [head, body] = raw.split('\r\n\r\n')
    expect(head).toContain('In-Reply-To: <2@x>\r\nReferences: <1@x> <2@x>')
    expect(head).not.toMatch(/^Bcc:/m)
    const subject = head.match(/=\?UTF-8\?B\?(.+?)\?=/)![1]
    expect(Buffer.from(subject, 'base64').toString()).toBe('Re: Café optreden')
    expect(Buffer.from(body, 'base64').toString()).toBe('Hé\r\nhallo')
  })

  it('links to the conversation in the right mailbox', () => {
    expect(gmailLink('18c2', 'band+x@gmail.com')).toBe('https://mail.google.com/mail/?authuser=band%2Bx%40gmail.com#all/18c2')
    expect(gmailLink('18c2', null)).toBe('https://mail.google.com/mail/u/0/#all/18c2')
  })

  it('reads nested plain text and sender names', () => {
    const data = Buffer.from('Één vraag? ').toString('base64url')
    expect(messageText({ mimeType: 'multipart/mixed', parts: [{ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data } }] }] })).toBe('Één vraag?')
    expect(parseSender('"Robin P." <r@x.be>')).toEqual({ name: 'Robin P.', email: 'r@x.be' })
    expect(parseSender('r@x.be')).toEqual({ name: 'r@x.be', email: 'r@x.be' })
  })
})

it('gigWindow covers travel time, late endings and whole days', () => {
  const hours = (w: { from: Date; to: Date }) => (w.to.getTime() - w.from.getTime()) / 3600_000
  expect(hours(gigWindow('2027-06-12', '20:00:00', '22:00:00'))).toBe(5)
  expect(hours(gigWindow('2027-06-12', '22:00', '01:00'))).toBe(6)
  expect(hours(gigWindow('2027-06-12', '20:00', null))).toBe(7)
  expect(hours(gigWindow('2027-06-12', null, null))).toBe(24)
})
