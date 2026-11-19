import mongoose from "mongoose";

mongoose.set("strictQuery", true);

// Cache the connection on globalThis so dev hot-reloads and warm serverless
// invocations reuse one connection instead of opening a new one per request.
const globalCache = globalThis as unknown as {
	__arenaMongo?: Promise<typeof mongoose>;
};

const connectDB = async (): Promise<void> => {
	if (mongoose.connection.readyState === 1) return;

	const url = process.env.MONGO_URL;
	if (!url) throw new Error("MONGO_URL is not set");

	if (!globalCache.__arenaMongo) {
		globalCache.__arenaMongo = mongoose
			.connect(url, { serverSelectionTimeoutMS: 8000 })
			.catch(error => {
				globalCache.__arenaMongo = undefined; // allow a retry on the next request
				throw error;
			});
	}
	await globalCache.__arenaMongo;
};

/** Is the database connected right now? (A probe: it never opens a connection itself.) */
export const databaseConnected = (): boolean =>
	mongoose.connection.readyState === 1;

export default connectDB;
