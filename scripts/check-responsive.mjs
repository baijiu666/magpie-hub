import { chromium } from "playwright"

const target = process.argv[2] ?? "http://localhost:5173/?gate=0"
const widths = [320, 360, 390, 414, 480, 640, 768, 820, 1024, 1280, 1440, 1920]

const browser = await chromium.launch()
let failures = 0

try {
  for (const width of widths) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 })
    try {
      await page.goto(target, { waitUntil: "networkidle", timeout: 30_000 })
      await page.waitForTimeout(600)

      const report = await page.evaluate(() => {
        const docWidth = document.documentElement.clientWidth
        const scrollWidth = document.documentElement.scrollWidth
        const offenders = []
        for (const element of document.querySelectorAll("body *")) {
          const box = element.getBoundingClientRect()
          if (box.width === 0 || box.height === 0) continue
          const right = box.right + window.scrollX
          if (right > docWidth + 1) {
            offenders.push({
              tag: element.tagName.toLowerCase(),
              cls: (element.getAttribute("class") ?? "").slice(0, 90),
              text: (element.textContent ?? "").trim().slice(0, 40),
              right: Math.round(right),
              width: Math.round(box.width)
            })
          }
        }
        offenders.sort((left, right) => right.right - left.right)
        return { docWidth, scrollWidth, offenders: offenders.slice(0, 6) }
      })

      const overflow = report.scrollWidth > report.docWidth + 1
      if (overflow) failures += 1
      console.log(
        `${String(width).padStart(4)}px | scrollWidth ${report.scrollWidth} vs ${report.docWidth} | ${overflow ? "溢出" : "正常"}`
      )
      if (overflow) {
        for (const item of report.offenders) {
          console.log(`        ${item.tag} right=${item.right} w=${item.width} :: ${item.cls}`)
          if (item.text) console.log(`          "${item.text}"`)
        }
      }
    } catch (error) {
      failures += 1
      console.log(`${String(width).padStart(4)}px | 打不开 ${target}: ${error.message}`)
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}

console.log(failures === 0 ? "全部宽度通过" : `仍有 ${failures} 个宽度未通过`)
process.exit(failures === 0 ? 0 : 1)
