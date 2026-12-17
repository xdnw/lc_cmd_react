import { LAB_ORIGIN } from './lab/plugin';

// All runtime destinations use the isolated server or inert local pages.
export default {
    'process.env.TEST': false,
    'process.env.BACKEND_URL': `${LAB_ORIGIN}/`,
    'process.env.API_URL': `${LAB_ORIGIN}/api/`,
    'process.env.EXTERNAL_URL': `${LAB_ORIGIN}/`,
    'process.env.WARS_FRONTEND_URL': `${LAB_ORIGIN}/__lab`,
    'process.env.APPLICATION': 'Locutus (LAB)',
    'process.env.ADMIN_ID': '900000000000000000',
    'process.env.BOT_ID': '900000000000000001',
    'process.env.BOT_INVITE': `${LAB_ORIGIN}/__lab`,
    'process.env.ADMIN_NATION': 92001,
    'process.env.DISCORD_INVITE': 'lab-disabled',
    'process.env.EMAIL': '',
    'process.env.REPOSITORY_URL': `${LAB_ORIGIN}/__lab`,
    'process.env.WIKI_URL': `${LAB_ORIGIN}/__lab`,
    'process.env.BASE_PATH': '/',
    'process.env.GTAG_ID': '',
    'process.env.instatus': '',
};
