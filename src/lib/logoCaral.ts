let logoDataUrl: Promise<string> | null = null;

export function cargarLogoCaral(): Promise<string> {
  if (!logoDataUrl) {
    logoDataUrl = fetch('/logo-caral.png')
      .then((response) => {
        if (!response.ok) throw new Error('No se pudo cargar el logo de Molino Caral.');
        return response.blob();
      })
      .then((blob) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result !== 'string') {
            reject(new Error('No se pudo preparar el logo de Molino Caral.'));
            return;
          }
          resolve(reader.result);
        };
        reader.onerror = () => reject(new Error('No se pudo leer el logo de Molino Caral.'));
        reader.readAsDataURL(blob);
      }))
      .catch((error: unknown) => {
        logoDataUrl = null;
        throw error;
      });
  }
  return logoDataUrl;
}
