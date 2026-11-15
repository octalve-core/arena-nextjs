// Every non-API URL other than `/` is rendered by the client app that
// AppHost (src/app/layout.tsx) keeps mounted; this route only has to exist so
// Next.js accepts the URL. Page selection happens in src/client/shell/PageRender.tsx.
export default function CatchAllPage() {
	return null;
}
