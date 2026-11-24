import * as api from '../api.js';
import { saveSession } from '../session.js';

const tabLogin = document.querySelector('#tab-login');
const tabSignup = document.querySelector('#tab-signup');
const formLogin = document.querySelector('#form-login');
const formSignup = document.querySelector('#form-signup');
const errorEl = document.querySelector('#auth-error');

function setTab(isLogin) {
  tabLogin.classList.toggle('active', isLogin);
  tabSignup.classList.toggle('active', !isLogin);
  formLogin.style.display = isLogin ? 'flex' : 'none';
  formSignup.style.display = isLogin ? 'none' : 'flex';
  errorEl.textContent = '';
}

tabLogin.addEventListener('click', () => setTab(true));
tabSignup.addEventListener('click', () => setTab(false));

formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.textContent = '';
  const data = new FormData(formLogin);
  const email = data.get('email');
  const password = data.get('password');

  const btn = formLogin.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = 'Signing in…';

  try {
    const res = await api.login({ email, password });
    saveSession(res);
    const destination = res.user?.role === 'organizer' ? '/organizer' : '/';
    location.href = destination;
  } catch (err) {
    errorEl.textContent = err.message || 'Login failed';
    btn.disabled = false;
    btn.textContent = 'Sign In';
  }
});

formSignup.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.textContent = '';
  const data = new FormData(formSignup);
  const name = data.get('name');
  const email = data.get('email');
  const password = data.get('password');
  const role = data.get('role');

  const btn = formSignup.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = 'Creating account…';

  try {
    const res = await api.signup({ name, email, password, role });
    saveSession(res);
    const destination = res.user?.role === 'organizer' ? '/organizer' : '/';
    location.href = destination;
  } catch (err) {
    errorEl.textContent = err.message || 'Signup failed';
    btn.disabled = false;
    btn.textContent = 'Create Account';
  }
});
