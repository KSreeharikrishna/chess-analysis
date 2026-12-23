declare module 'plotly.js-basic-dist-min' {
  interface PlotlyApi {
    react(element: HTMLElement, data: object[], layout: object, config: object): Promise<unknown>
    relayout(element: HTMLElement, change: object): Promise<unknown>
    purge(element: HTMLElement): void
  }
  const Plotly: PlotlyApi
  export default Plotly
}
