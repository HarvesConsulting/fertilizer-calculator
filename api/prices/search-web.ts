import {
  handleSearchWebRequest,
  type NodeHttpRequest,
  type NodeHttpResponse,
} from '../../server/priceApiHandlers.ts';

export default async function handler(req: NodeHttpRequest, res: NodeHttpResponse): Promise<void> {
  await handleSearchWebRequest(req, res);
}
