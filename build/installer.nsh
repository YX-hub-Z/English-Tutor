!macro customUnInstall
  MessageBox MB_YESNO|MB_ICONQUESTION "是否同时删除学习数据（生词本、学习记录、检测记录等）？$\n$\n选择“是”将删除所有用户数据，选择“否”将保留。" IDYES deleteData IDNO keepData
  deleteData:
    RMDir /r "$APPDATA\English Tutor"
  keepData:
!macroend
