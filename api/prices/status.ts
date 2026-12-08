import {
  handlePriceApiStatusRequest,
  type NodeHttpRequest,
  type NodeHttpResponse,
} from '../../server/priceApiHandlers.ts';

export default function handler(req: NodeHttpRequest, res: NodeHttpResponse): void {
  handlePriceApiStatusRequest(req, res, 'vercel');
}
