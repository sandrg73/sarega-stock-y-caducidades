import { useSearchParams } from 'react-router-dom';

export function useFichaEnlazada<T extends { id: string }>(parametro: string, registros: readonly T[], listo: boolean) {
  const [params, setParams] = useSearchParams();
  const id = params.get(parametro);
  const registro = listo && id ? registros.find(r => r.id === id) : undefined;
  return {
    registro,
    noEncontrado: listo && !!id && !registro,
    cerrar: () => {
      if (!id) return;
      const siguientes = new URLSearchParams(params);
      siguientes.delete(parametro);
      setParams(siguientes, { replace: true });
    },
  };
}
