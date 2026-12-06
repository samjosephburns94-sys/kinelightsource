/** Vite: `import url from 'file?url'` gives the file's address; `?raw` gives its text. */
declare module '*?url' {
  const src: string;
  export default src;
}
declare module '*?raw' {
  const text: string;
  export default text;
}
