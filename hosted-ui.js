if (window.APP_CONFIG?.hosted) {
  document.querySelector('.local-badge').lastChild.textContent = ' 영상은 분석 서버에서 처리돼요';
  document.querySelector('.page-heading p').textContent = '예배 영상을 분석 서버로 보내 순서별 구간을 제안해요. 확인 후 편집·게시할 수 있어요.';
  const menu = document.querySelector('#profile-menu');
  const button = document.createElement('button');
  button.textContent = '로그아웃';
  button.setAttribute('role', 'menuitem');
  button.onclick = async () => {
    const response = await fetch('/api/auth/logout', {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    if (response.ok) location.href = '/login.html';
  };
  menu.append(button);
  const privacy = document.createElement('a');
  privacy.href = '/privacy.html'; privacy.textContent = '개인정보 안내';
  document.querySelector('.sidebar-bottom').append(privacy);
}
