import { EmpresaScopedRepository } from './base';

export class DocumentosArchivoRepository extends EmpresaScopedRepository<'documentosArchivo'> {
  constructor() {
    super('documentosArchivo');
  }
}

export const documentosArchivoRepository = new DocumentosArchivoRepository();
