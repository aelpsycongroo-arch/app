// pdfmake 0.2 ships no types; documents.ts reads only what it needs from it.
declare module 'pdfmake/build/pdfmake' {
  const pdfMake: unknown;
  export default pdfMake;
}
