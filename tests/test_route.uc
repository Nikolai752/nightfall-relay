
const page = loadfile(ARGV[0], { raw_mode: false });
const group = 'luci-app-nightfall-relay';
function execute(session, acl, stock) {
 let scope = {
   ctx: { authsession: session, authacl: { 'access-group': acl } },
   http: { formvalue: (k) => stock },
   dispatcher: { build_url: (path) => '/cgi-bin/luci/' + path },
   include: (p) => print('<INCLUDE:' + p + '>'),
   _: (s) => s
 };
 return render(() => call(page, null, scope));
}
function verify(condition,label){if(!condition)die('FAIL '+label)}
let active = execute('test-session', { [group]: {read: ['nightfall.relay']} }, null);
verify(index(active,"instantiateView('nightfall-relay/overview')") >= 0,'authorized dashboard');
verify(index(active,'?stock=1') >= 0, 'native fallback link');
verify(index(active,'Штатный обзор')>=0,'localized fallback label');
verify(index(active,'<INCLUDE:admin_status/index>') < 0,'no duplicate stock view');
for(let t in [execute('test-session', { [group]: {read: []} }, '1'), execute('test-session', {}, null), execute(null, { [group]: {read: []} }, null)]) {
 verify(index(t,'<INCLUDE:admin_status/index>')>=0,'native template fallback');
 verify(index(t,'instantiateView')<0,'no unauthorized app');
}
print('PASS: Native OpenWrt ucode template, authorized/default, stock link branch, denied/missing session.\n');
