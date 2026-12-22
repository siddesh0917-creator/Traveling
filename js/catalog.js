/**
 * Travelove – Local Catalog Metadata
 * Mirrors the exact destinations and packages present in index.html.
 * Database tables `public.destinations` and `public.packages` are seeded
 * with the same slugs so homepage cards map cleanly to Supabase records.
 */

export const DESTINATIONS_CATALOG = [
    {
        slug: 'maldives',
        name: 'Maldives',
        location: 'Indian Ocean',
        rating: 4.9,
        description: 'Overwater villas, vibrant coral reefs, and crystal-clear lagoons designed for pure island relaxation.',
        image_url: 'https://images.unsplash.com/photo-1514282401047-d79a71a590e8?auto=format&fit=crop&w=1000&q=80',
        page_url: 'index.html#destinations',
    },
    {
        slug: 'bali',
        name: 'Bali',
        location: 'Indonesia',
        rating: 4.8,
        description: 'Lush rice terraces, iconic cliffside temples, peaceful beaches, and rich island traditions.',
        image_url: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1000&q=80',
        page_url: 'index.html#destinations',
    },
    {
        slug: 'switzerland',
        name: 'Switzerland',
        location: 'Europe',
        rating: 4.9,
        description: 'Snow-capped Alpine peaks, scenic train journeys, and mirror-like lakes in charming villages.',
        image_url: 'https://images.unsplash.com/photo-1659467551787-ddf025992ae7?auto=format&fit=crop&w=1000&q=80',
        page_url: 'index.html#destinations',
    },
    {
        slug: 'thailand',
        name: 'Thailand',
        location: 'Southeast Asia',
        rating: 4.8,
        description: 'Dramatic limestone islands, golden temples, bustling street markets, and warm hospitality.',
        image_url: 'https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?auto=format&fit=crop&w=1000&q=80',
        page_url: 'index.html#destinations',
    },
];

export const PACKAGES_CATALOG = [
    {
        slug: 'tropical-island-escape',
        name: 'Tropical Island Escape',
        destination: 'Maldives',
        duration: '5 Days / 4 Nights',
        price_usd: 1299,
        price_unit: 'person',
        description: 'Unwind by turquoise waters with resort comfort, guided snorkeling, and seamless island transfers.',
        image_url: 'https://images.unsplash.com/photo-1514282401047-d79a71a590e8?auto=format&fit=crop&w=1000&q=80',
        page_url: 'index.html#packages',
    },
    {
        slug: 'island-culture-discovery',
        name: 'Island & Culture Discovery',
        destination: 'Bali & Thailand',
        duration: '8 Days / 7 Nights',
        price_usd: 1599,
        price_unit: 'person',
        description: "Pair Bali's serene temples and terraces with Thailand's iconic islands in one balanced adventure.",
        image_url: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1000&q=80',
        page_url: 'index.html#packages',
    },
    {
        slug: 'swiss-alpine-explorer',
        name: 'Swiss Alpine Explorer',
        destination: 'Switzerland',
        duration: '7 Days / 6 Nights',
        price_usd: 2199,
        price_unit: 'person',
        description: 'Travel across dramatic mountain valleys, lakeside towns, and panoramic Alpine rail routes.',
        image_url: 'https://images.unsplash.com/photo-1659467551787-ddf025992ae7?auto=format&fit=crop&w=1000&q=80',
        page_url: 'index.html#packages',
    },
];
