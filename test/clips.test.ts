import type { RenderOptions } from '../src'
import { describe, expect, it } from 'bun:test'
import { parseSVG, rasterize } from '../src'

function draw(body: string, options: RenderOptions = {}): ReturnType<typeof rasterize> {
  return rasterize(parseSVG(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs>${body}</svg>`), { width: 100, height: 100, ...options })
}

function pixel(fb: ReturnType<typeof rasterize>, x: number, y: number): number[] {
  return [...fb.data.slice((y * fb.width + x) * 4, (y * fb.width + x) * 4 + 4)]
}

const CONTENT = `
  <circle cx="35" cy="30" r="24" fill="#e11d48"/>
  <path d="M-40 70L60 20L140 90" fill="none" stroke="#2563eb" stroke-width="9" stroke-linejoin="round"/>
  <path d="M10 10h30v30h-30zM300 10h30v30h-30z" fill="url(#g)" fill-opacity="0.5"/>
  <path d="M20 90L70 50" stroke="url(#g)" stroke-width="6"/>`

describe('a clip that is a plain rectangle', () => {
  // The same rectangle as a path takes the way every other clip takes, through a layer.
  for (const [name, x, y, width, height] of [
    ['on whole pixels', 10, 15, 60, 50],
    ['between pixels', 10.3, 15.6, 60.5, 50.2],
    ['past the picture', -20.5, -10, 90.7, 300],
    ['narrower than a pixel', 40.2, 10, 0.5, 60],
    ['nowhere in the picture', 200, 10, 20, 20],
  ] as const) {
    it(`draws the same picture as the same clip drawn as a path, ${name}`, () => {
      const rect = `<rect x="${x}" y="${y}" width="${width}" height="${height}"/>`
      const path = `<path d="M${x} ${y}h${width}v${height}h${-width}z"/>`
      const [a, b] = [rect, path].map(clip =>
        draw(`<rect width="100" height="100" fill="#fff"/><clipPath id="c">${clip}</clipPath><g clip-path="url(#c)">${CONTENT}</g>`))
      const worst = a!.data.reduce((most, value, index) => Math.max(most, Math.abs(value - b!.data[index]!)), 0)
      expect(worst).toBeLessThanOrEqual(2)
    })
  }

  it('holds inside another clip', () => {
    const fb = draw(`<clipPath id="a"><rect width="50" height="100"/></clipPath><clipPath id="b"><rect width="100" height="50"/></clipPath>
      <g clip-path="url(#a)"><g clip-path="url(#b)"><rect width="100" height="100" fill="#e11d48"/></g></g>`)
    expect([[25, 25], [75, 25], [25, 75], [75, 75]].map(([x, y]) => pixel(fb, x!, y!)[3])).toEqual([255, 0, 0, 0])
  })

  it('lets nothing through where the clipped shape has a gradient outline', () => {
    const fb = draw(`<clipPath id="c"><path d="M20 20h40v40h-40z"/></clipPath><g clip-path="url(#c)" stroke="url(#g)" stroke-width="20"><path d="M0 40H100"/></g>`)
    expect(pixel(fb, 40, 40)[3]).toBe(255)
    expect(pixel(fb, 15, 40)[3]).toBe(0)
    expect(pixel(fb, 65, 40)[3]).toBe(0)
  })

  it('keeps the opacity of the shape it clips', () => {
    const fb = draw('<clipPath id="c"><rect width="50" height="50"/></clipPath><rect width="100" height="100" opacity="0.5" clip-path="url(#c)"/>')
    expect(pixel(fb, 20, 20)).toEqual([0, 0, 0, 128])
    expect(pixel(fb, 70, 20)[3]).toBe(0)
  })

  it('clips an image', () => {
    const imageResolver = (): { width: number, height: number, data: Uint8Array } => ({ width: 2, height: 2, data: new Uint8Array(16).fill(255) })
    const fb = draw('<clipPath id="c"><rect width="50" height="100"/></clipPath><image href="a.png" width="100" height="100" clip-path="url(#c)"/>', { imageResolver })
    expect(pixel(fb, 20, 50)[3]).toBe(255)
    expect(pixel(fb, 70, 50)[3]).toBe(0)
  })
})

describe('shapes outside the picture', () => {
  it('leave what is inside as it was, whichever fill rule', () => {
    const ring = 'M20 20h60v60h-60zM35 35h30v30h-30z'
    for (const rule of ['nonzero', 'evenodd']) {
      const near = draw(`<path d="${ring}" fill-rule="${rule}"/>`)
      const far = draw(`<path d="${ring}M-90 20h60v60h-60zM20 400h9v9h-9z" fill-rule="${rule}"/>`)
      expect(Buffer.compare(near.data, far.data)).toBe(0)
    }
  })

  it('still draws the sharp corner of a line that runs just outside', () => {
    // The point of the join reaches into the picture; the line itself does not.
    const fb = draw('<path d="M-40 -30L50 -6L140 -30" fill="none" stroke="#000" stroke-width="16" stroke-miterlimit="10"/>')
    expect(pixel(fb, 50, 1)[3]).toBeGreaterThan(0)
  })
})
