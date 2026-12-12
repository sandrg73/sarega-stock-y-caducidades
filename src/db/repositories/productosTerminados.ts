import { EmpresaScopedRepository } from './base';

export class ProductosTerminadosRepository extends EmpresaScopedRepository<'productosTerminados'> {
  constructor() {
    super('productosTerminados');
  }
}

export const productosTerminadosRepository = new ProductosTerminadosRepository();
