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

  it('attaches a file', () => {
    const data = Buffer.from('%PDF song list '.repeat(20)).toString('base64')
    const raw = Buffer.from(buildReply({ to: 'a@b.c', subject: 'x', body: 'Hé', messageId: '', references: '', file: { name: "Hanne's été.pdf", mime: 'application/pdf', data } }), 'base64url').toString()
    expect(raw).toMatch(/^To: a@b\.c\r\nSubject: Re: x\r\nMIME-Version: 1\.0\r\nContent-Type: multipart\/mixed; boundary="bearfeet-hq-part"\r\n\r\n--bearfeet-hq-part\r\n/)
    const [, text, file, end] = raw.split('--bearfeet-hq-part')
    expect(Buffer.from(text.split('\r\n\r\n')[1], 'base64').toString()).toBe('Hé')
    expect(file).toContain("filename*=UTF-8''Hanne%27s%20%C3%A9t%C3%A9.pdf")
    expect(file.split('\r\n\r\n')[1].replace(/\r\n/g, '')).toBe(data)
    expect(end).toBe('--')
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
