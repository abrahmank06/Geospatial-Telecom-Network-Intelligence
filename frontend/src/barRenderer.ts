import { init, use } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'

use([BarChart, GridComponent, SVGRenderer])

export function render(element: HTMLDivElement, rows: { label: string; count: number | null; color?: string }[], total: number) {
  const chart = init(element, undefined, { renderer: 'svg' })
  const style = getComputedStyle(element)
  const observer = new ResizeObserver(() => chart.resize())
  try {
    chart.setOption({
      animation: false,
      grid: { left: 0, right: 0, top: 0, bottom: 0 },
      xAxis: { type: 'value', min: 0, max: total, show: false },
      yAxis: { type: 'category', data: rows.map(row => row.label), inverse: true, show: false },
      series: [{
        type: 'bar', silent: true, barWidth: 12, showBackground: true,
        backgroundStyle: { color: style.getPropertyValue('--color-porcelain').trim(), borderRadius: 3 },
        data: rows.map(row => ({
          value: row.count,
          itemStyle: { color: row.color ?? style.getPropertyValue('--color-accent').trim(), borderRadius: 3 },
        })),
      }],
    })
    observer.observe(element)
  } catch (error) {
    chart.dispose()
    throw error
  }
  return () => { observer.disconnect(); chart.dispose() }
}
