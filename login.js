async function submitAccount(action) {
  const message = document.getElementById('message');
  const form = document.getElementById('form');
  if (!form.reportValidity()) return;
  try {
    const response = await fetch('/api/auth/' + action, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:document.getElementById('email').value,password:document.getElementById('password').value,invite:document.getElementById('invite').value})});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    location.href = '/';
  } catch (error) { message.textContent = error.message || '로그인에 실패했어요.'; }
}
document.getElementById('form').addEventListener('submit', e => {e.preventDefault();submitAccount('login')});
document.getElementById('register').addEventListener('click', () => submitAccount('register'));
