import { EmpresaScopedRepository } from './base';

export class ElaboracionesRepository extends EmpresaScopedRepository<'elaboraciones'> {
  constructor() {
    super('elaboraciones');
  }
}

export const elaboracionesRepository = new ElaboracionesRepository();
