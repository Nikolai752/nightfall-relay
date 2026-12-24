// Render the shipped LuCI template, including actual stock header and footer,
// with a synthetic environment. No router filesystem, session or ubus backend.
const project = ARGV[0], stock = ARGV[1], route = ARGV[2], old = ARGV[3], fallback = ARGV[4], theme = ARGV[5] == 'nightfall-relay' ? 'nightfall-relay' : 'bootstrap';
let path = ['admin','status',route];
let template = project + '/payload/usr/share/ucode/luci/template/nightfall-relay/overview.ut';
let stockpath = stock + '/usr/share/ucode/luci/template/';
let scope = {
    ctx: { authsession: '00000000000000000000000000000000', authtoken: 'demo', request_path: path, path, authacl: { 'access-group': { 'luci-app-nightfall-relay': { read: true } } } },
    dispatcher: { lang: 'ru', build_url: (...args) => '/cgi-bin/luci/' + join('/', args), lookup: () => false, rollback_pending: () => null },
    http: { formvalue: (k) => fallback == '1' ? '1' : null, prepare_content: () => null, getenv: (k) => ({ SCRIPT_NAME: '/cgi-bin/luci', PATH_INFO: '/admin/status/' + route, DOCUMENT_ROOT: '/www' })[k] },
    ubus: { call: () => ({ hostname: 'RE3000', rootfs_type: 'squashfs' }) },
    config: { main: { pollinterval: 5 }, apply: {} }, dispatched: { title: 'Обзор' }, node: { title: 'Обзор' },
    view: 'nightfall-relay/overview', theme, media: '/luci-static/' + theme, resource: '/luci-static/resources', pkgs_update_time: 'fixture-stable',
    version: { luciname: 'LuCI', luciversion: '25.12', distname: 'OpenWrt', distversion: '25.12.7', distrevision: 'fixture' },
    rollback_token: null, blank_page: false, lua_active: false,
    _: (s) => s, striptags: (s) => s, entityencode: (s) => s
};
scope.include = (p) => call(loadfile(p == 'nightfall-relay/overview' ? template : index(p, 'themes/nightfall-relay/') == 0 ? project + '/payload/usr/share/ucode/luci/template/' + p + '.ut' : stockpath + p + '.ut', {raw_mode:false}), null, scope);
// Alpha17 used LuCI's generic view.ut for the dedicated menu route.
print(render(() => scope.include(old == '1' && route == 'nightfall-relay' ? 'view' : 'nightfall-relay/overview')));
