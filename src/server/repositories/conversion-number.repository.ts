import { postgresConversionNumberRepository } from "./postgres/conversion-number";

/** What the conversion-number repository does, whichever database answers. */
export interface ConversionNumberRepository {
	findByNetwork(network: string): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	build(data: object): any;
	save(doc: any): PromiseLike<unknown>;
	remove(id: unknown): PromiseLike<any>;
	update(id: unknown, patch: object): PromiseLike<any>;
	listPublic(): PromiseLike<any[]>;
}

export const conversionNumberRepository: ConversionNumberRepository =
	postgresConversionNumberRepository;
