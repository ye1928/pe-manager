function init() {
  updateDate();
  renderPEFund();
  updateStorageSize();
  initExcelImport();
  initNewsPage();
  initKnowledgePage();
  renderVoteCardsPending();
  updateVoteHistoryCount();
  refreshCustomerSelect();

  // 大师投票按钮
  document.getElementById('btn-run-vote').addEventListener('click', runVote);

  // 投票页 Enter 快捷提交
  document.getElementById('vote-position').addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      runVote();
    }
  });

  // 保存投票按钮
  document.getElementById('btn-save-vote').addEventListener('click', saveCurrentVote);

  // 全局快捷键：Ctrl/⌘+K 聚焦当前页搜索框，Esc 清空并退出
  // （搜索框分散在基金/股票/期货/资讯/知识库五页，靠按钮点击要先找位置）
  const SEARCH_IDS = ['fund-search', 'stock-search', 'futures-search', 'news-search', 'knowledge-search'];
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      const box = SEARCH_IDS.map(id => document.getElementById(id)).find(el => el && el.offsetParent !== null);
      if (box) { e.preventDefault(); box.focus(); box.select(); }
      return;
    }
    if (e.key === 'Escape') {
      const el = document.activeElement;
      if (el && el.id && SEARCH_IDS.indexOf(el.id) >= 0 && el.value) {
        el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  });


  // 投票 Tab 切换
  document.getElementById('vote-tabs').addEventListener('click', function(e) {
    const tab = e.target.closest('[data-vote-tab]');
    if (tab) {
      switchVoteTab(tab.dataset.voteTab);
    }
  });

  // 初始加载总览仪表盘
  switchPage('overview');
}

init();
