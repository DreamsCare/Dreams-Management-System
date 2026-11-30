import html2pdf from 'html2pdf.js';

export function createLeaveLetterPdfBlob(element) {
  return html2pdf().set({
    margin: 0,
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
    pagebreak: { mode: ['avoid-all'] }
  }).from(element).toCanvas().toPdf().outputPdf('blob').thenExternal(blob => {
    if (!(blob instanceof Blob) || !blob.size) throw new Error('The leave letter PDF could not be generated.');
    return blob;
  });
}

export default async function downloadLeaveLetterPdf(element, filename) {
  const blob = await createLeaveLetterPdfBlob(element);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return blob.size;
}
