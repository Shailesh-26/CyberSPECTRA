1. Windows PowerShell 5.1
Copyright (C) Microsoft Corporation. All rights reserved.

PS C:\Users\shail> node -v
v24.21.0
PS C:\Users\shail> py --list
py : The term 'py' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the spelling of the name, or if a path was
included, verify that the path is correct and try again.
At line:1 char:1
+ py --list
+ ~~
    + CategoryInfo          : ObjectNotFound: (py:String) [], CommandNotFoundException
    + FullyQualifiedErrorId : CommandNotFoundException

PS C:\Users\shail> python --version
Python 3.14.6
PS C:\Users\shail> python -c "import sys; print(sys.executable)"
C:\Python314\python.exe
PS C:\Users\shail> where.exe python
C:\Python314\python.exe
PS C:\Users\shail> where.exe py
INFO: Could not find files for the given pattern(s).
PS C:\Users\shail> python --list
Unknown option: --list
usage: C:\Python314\python.exe [option] ... [-c cmd | -m mod | file | -] [arg] ...
Try `python -h' for more information.
PS C:\Users\shail> git --version
git version 2.51.0.windows.2
PS C:\Users\shail> git config --global user.name
Shailesh Sulakay
PS C:\Users\shail> git config --global user.email
shaileshsulakay@gmail.com
PS C:\Users\shail> python list
C:\Python314\python.exe: can't open file 'C:\\Users\\shail\\list': [Errno 2] No such file or directory


2. i have downloaded PostgreSQL 19.0 since it is the lastest version i found on their downloads page, or should i download 17.12 as u said?


3. Installation Directory: C:\Program Files\PostgreSQL\19
Server Installation Directory: C:\Program Files\PostgreSQL\19
Data Directory: C:\Program Files\PostgreSQL\19\data
Database Port: 5432
Database Superuser: postgres
Operating System Account: NT AUTHORITY\NetworkService
Database Service: postgresql-x64-19
Command Line Tools Installation Directory: C:\Program Files\PostgreSQL\19
Installation Log: C:\Users\shail\AppData\Local\Temp\install-postgresql.log


4. CREATE DATABASE
Query returned successfully in 884 msec.


5. 