// WO-AEO-SHOPIFY-001: entry for the Shopify embedded app (shopify.html).
import { createRoot } from 'react-dom/client';
import { ShopifyApp } from './ShopifyApp';

createRoot(document.getElementById('root')!).render(<ShopifyApp />);
