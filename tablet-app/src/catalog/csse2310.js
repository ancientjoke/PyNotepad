// CSSE2310: topics, formulas, questions and lessons. The topics follow the learning outcomes in the
// public course profile of the University of Queensland; the texts are written for this app.
// See courses.js and lessons.js for the form.

const t = String.raw, x = (tex) => ({ tex }), code = (...lines) => ({ code: lines.join("\n") }), fig = (id) => ({ fig: id });
const topic = (n, figs, formulas, cards, tasks, words, lesson) => ({ n, figs: figs.split(" "), ready: [], formulas, cards, tasks: tasks.split(" ").filter(Boolean), words, lesson });

export const CSSE2310 = { id: "CSSE2310", n: "Computer Systems Principles and Programming", topics: [
  topic("Shell, commands, scripts", "permbits pipefig fdtable", [
    ["Permissions as a number", t`4r + 2w + x \ \text{for user, group, others}`, "each of r, w, x is 0 or 1"],
    ["Effect of umask", t`\text{mode} = 0666 \ \&\ \sim\!\text{umask}`, "for new files; 0777 for new directories"],
  ], [
    ["What do >, >> and < do?", "> sends standard output to a file and empties it first, >> appends, < takes standard input from a file."],
    ["How is standard error sent to a file?", "2> file. With > file 2>&1 both outputs go there; the order matters."],
    ["What does a | b do?", "Both programs run at the same time. The standard output of a is the standard input of b."],
    ["What does x mean for a directory?", "One may enter it and use the files in it. r only allows listing the names."],
    ["Which exit status means success?", "0. Everything else is an error. The shell keeps it in $?."],
    ["What is the difference between '$HOME' and \"$HOME\"?", "In double quotes the variable is replaced, in single quotes nothing is."],
    ["What is the first line #!/bin/bash for?", "It tells the system which program runs the script."],
  ], "perms", "shell bash command script permission chmod umask directory grep sort cut wc redirect redirection pipe pipeline wildcard glob variable environment terminal ls cd mkdir unix linux svn subversion commit checkout repository", {
    idea: ["The shell reads a line, splits it into words, replaces variables and wildcards, and only then starts the program. A program never sees * or $HOME, only what they became.", "Small programs are combined: each reads standard input and writes standard output, and a pipe connects them.", fig("pipefig"), "Every file has three groups of permissions: for its owner, its group and all others.", fig("permbits")],
    steps: ["Say what goes in and what should come out.", "Build a pipeline step by step, and look at the output after each step.", "Common pieces: grep picks lines, cut picks columns, sort sorts, uniq -c counts equal neighbours, wc -l counts lines, head and tail take the ends.", "In a script: put quotes around variables, and check the exit status.", "Permissions: write rwx for each group, add 4, 2 and 1."],
    ask: ["Show the three users who own most of the processes. Then make run.sh executable for its owner only, and readable for the group."],
    working: ["ps prints one line for each process, the user in the first column:", code("ps -eo user="), "Equal lines have to stand together to be counted:", code("ps -eo user= | sort | uniq -c"), "Now by number, the largest first, and only three:", code("ps -eo user= | sort | uniq -c | sort -rn | head -3"), "Permissions: owner rwx = 7, group r-- = 4, others --- = 0:", code("chmod 740 run.sh")],
    watch: ["uniq only sees neighbours: sort first.", "Spaces around = in a script: name = 3 runs a program called name.", "A | B with sudo or cd: each part of a pipeline is a process of its own, so cd there has no effect outside."],
  }),
  topic("C: pointers, arrays, strings", "pointers argvfig procmem", [
    ["Element of an array", t`\texttt{a[i]} = \texttt{*(a + i)}`, "the address grows by i times the size of an element"],
    ["Address of an element", t`\&a[i] = a + i \cdot \text{sizeof}(a[0])`, "counted in bytes"],
    ["Memory for a string", t`\text{strlen}(s) + 1`, "one more byte for the 0 at the end"],
  ], [
    ["What does a pointer contain?", "An address: the place in memory where something is stored."],
    ["Where do local variables live, where does malloc() memory?", "Local variables on the stack, until the function returns. malloc() memory on the heap, until free()."],
    ["What is wrong with returning the address of a local variable?", "The variable is gone after the return. The pointer points to memory that is used for something else."],
    ["How does a function change a variable of its caller?", "It gets the address: void set(int *p) { *p = 3; }"],
    ["What is the difference between char *s = \"hi\" and char s[] = \"hi\"?", "The first points to a constant that must not be changed. The second is an own array of 3 bytes."],
    ["What does sizeof give for an array that is a parameter?", "The size of a pointer. The length has to be passed as well."],
    ["What is argv[argc]?", "NULL. argv[0] is the name of the program."],
  ], "ptrmath", "pointer array string char malloc free calloc realloc heap stack struct typedef sizeof strlen strcpy argv argc function parameter dereference address memory null segmentation fault leak valgrind", {
    idea: ["A pointer is a variable that holds an address. & gives the address of something, * goes to what is there.", fig("pointers"), "An array name turns into the address of its first element. Adding 1 to a pointer moves it by one element, not by one byte.", "A string is an array of char that ends with a byte 0. Nothing else marks its end."],
    steps: ["Draw boxes for the variables, and an arrow for each pointer.", "Ask for each piece of memory: who allocates it, who frees it, how long does it live?", "malloc: calculate the size, check for NULL.", "Go through the program line by line and change the drawing.", "Test with valgrind: it finds leaks and reads outside of arrays."],
    ask: ["Write a function that returns a copy of a string. What does the caller have to do?"],
    working: ["The copy has to live on after the function, so it cannot be a local array. It needs one byte more than the text:", code("char *copy(const char *s) {", "    char *new = malloc(strlen(s) + 1);", "    if (new == NULL) {", "        return NULL;", "    }", "    strcpy(new, s);", "    return new;", "}"), "strcpy also copies the 0 at the end. The caller owns the memory now and frees it once:", code("char *mine = copy(\"hello\");", "/* use it */", "free(mine);")],
    watch: ["Forgetting the byte for the 0.", "Using memory after free(), or freeing it twice.", "sizeof(pointer) instead of the size of what it points to.", "Comparing strings with ==. That compares addresses; strcmp() compares the text."], explore: "cmemory",
  }),
  topic("Building and debugging C", "gccsteps makedeps", [
    ["When make rebuilds", t`t_{\text{target}} < t_{\text{dependency}}`, "if anything it depends on is newer"],
  ], [
    ["Which four steps turn main.c into a program?", "Preprocessor, compiler, assembler, linker."],
    ["What does gcc -c do?", "It compiles to an object file (.o) and does not link."],
    ["What belongs into a header file?", "Declarations: prototypes, types, macros. Not the code of functions."],
    ["What are #ifndef guards for?", "They keep a header from being included twice in one file."],
    ["What does -g do, and what does -Wall do?", "-g adds information for the debugger, -Wall turns on warnings."],
    ["What does \"undefined reference\" mean?", "The linker did not find the code of a function: an object file or a library is missing."],
    ["What must a command line in a Makefile begin with?", "A tab."],
  ], "", "gcc compile compiler linker preprocessor makefile make target header object library gdb debug debugger breakpoint valgrind warning flag include define macro static extern", {
    idea: ["A program of several files is built in two parts: each .c file is compiled on its own to a .o file, then the linker joins them.", fig("gccsteps"), "make knows what depends on what, and rebuilds only what is older than something it depends on.", fig("makedeps")],
    steps: ["Compile error: read the first message, it often causes the rest.", "Linker error: is the function in a file that is linked, and spelled the same?", "Crash: build with -g, run it in gdb, type bt to see how it got there.", "Wrong result: set a breakpoint, step with next, look at variables with print.", "Strange behaviour that changes: valgrind."],
    ask: ["prog consists of main.c and util.c; both include util.h. Write a Makefile. What is rebuilt after util.c was changed?"],
    working: [code("CFLAGS = -Wall -Wextra -pedantic -std=gnu99 -g", "", "prog: main.o util.o", "\tgcc $(CFLAGS) -o prog main.o util.o", "", "main.o: main.c util.h", "\tgcc $(CFLAGS) -c main.c", "", "util.o: util.c util.h", "\tgcc $(CFLAGS) -c util.c"), "util.c is newer than util.o, so util.o is rebuilt. Now util.o is newer than prog, so prog is linked again.", "main.o stays: nothing it depends on has changed. After a change of util.h everything is rebuilt."],
    watch: ["Spaces instead of a tab before the command.", "Leaving headers out of the dependencies: old object files stay.", "Including a .c file."],
  }),
  topic("Files and system calls", "fdtable inodefig", [
    ["Place in a file", t`\text{offset}_{\text{new}} = \text{offset} + n`, "after reading or writing n bytes"],
  ], [
    ["Which descriptors are open when a program starts?", "0 standard input, 1 standard output, 2 standard error."],
    ["What is the difference between fopen() and open()?", "open() is a system call and gives a descriptor (int). fopen() is from the C library, gives a FILE * and has a buffer."],
    ["What does read() return at the end of a file?", "0. \u22121 is an error, a positive number is the count of bytes, which can be less than asked for."],
    ["Why does text from printf() sometimes appear late?", "It waits in the buffer until that is full, a line ends (on a terminal), or fflush() or exit() is called."],
    ["What does a system call do?", "It switches to the kernel, which does something the program itself may not, such as using a disk."],
    ["What do perror() and errno tell?", "Why the last system call or library function failed."],
  ], "", "file open read write close fopen fgets fprintf printf buffer buffered fflush descriptor stdin stdout stderr stream errno perror system call kernel offset lseek eof dup", {
    idea: ["A program cannot touch the disk or the network itself. It asks the kernel with a system call, and the kernel answers with a small number for each open file: the descriptor.", fig("fdtable"), "The C library puts a buffer around it: many small fprintf() calls become one write(). That is fast, but the text may still wait in the buffer when the program crashes or forks."],
    steps: ["Open the file and check the result at once.", "Read in a loop until the end; handle errors (\u22121) and the end (0) differently.", "write() may write less than asked for: repeat with the rest.", "Close what you opened.", "Errors go to stderr, with a useful exit status."],
    ask: ["Copy standard input to standard output with system calls only."],
    working: [code("char buffer[4096];", "ssize_t n;", "while ((n = read(0, buffer, sizeof(buffer))) > 0) {", "    ssize_t done = 0;", "    while (done < n) {", "        ssize_t w = write(1, buffer + done, n - done);", "        if (w < 0) {", "            perror(\"write\");", "            exit(1);", "        }", "        done += w;", "    }", "}"), "The loop ends when read() gives 0 (end) or \u22121 (error). Tell them apart:", code("if (n < 0) {", "    perror(\"read\");", "    exit(1);", "}")],
    watch: ["Treating the bytes of read() as a string. There is no 0 at the end.", "while (!feof(f)): the end is known only after reading has failed. Test the result of fgets().", "Mixing printf() and write(): the order can be different from the source."],
  }),
  topic("Processes: fork, exec, wait", "forkexec forktree pstate procmem", [
    ["Processes after n forks", t`2^n`, "if every process carries out each fork()"],
    ["Exit status of a child", t`\texttt{WEXITSTATUS(status)} \in 0 \dots 255`, "only if WIFEXITED(status) is true"],
  ], [
    ["What does fork() return?", "0 in the child, the process ID of the child in the parent, \u22121 if it failed."],
    ["What do parent and child share after fork()?", "Not their memory: the child has a copy. Open files are shared, with their offset."],
    ["What happens after a successful exec()?", "The program is replaced and never comes back. Code after exec() runs only if it failed."],
    ["What is a zombie?", "A process that has ended, but whose parent has not called wait() yet."],
    ["What happens to a child whose parent ends first?", "It becomes an orphan and is adopted by process 1 (init), which waits for it."],
    ["What does waitpid(pid, &status, WNOHANG) do?", "It looks whether the child has ended, and returns 0 at once if not."],
    ["Can you predict whether parent or child runs first?", "No. Only wait(), pipes or other means give an order."],
  ], "forks", "process fork exec execvp execlp wait waitpid child parent zombie orphan pid getpid exit status scheduler context switch signal sigint sigchld sigaction kill handler", {
    idea: ["fork() makes a copy of the running process. Both go on after the call; only the result is different: 0 in the child, the number of the child in the parent.", fig("forkexec"), "exec() loads another program into the same process. wait() makes the parent wait and tells how the child ended. A shell is hardly more than these three in a loop."],
    steps: ["Draw a line for each process, and split it at each fork().", "Write next to the lines what the result of fork() was, and which branch of the if runs.", "Order: only wait() gives certainty. Everything else can come in any order.", "Count: without if, each fork() doubles the number of processes.", "In the child always end with exec() or exit(), or it runs the code of the parent."],
    ask: ["What does this program print, and in which order?", code("printf(\"A\\n\");", "fflush(stdout);", "if (fork() == 0) {", "    printf(\"B\\n\");", "    exit(3);", "}", "int status;", "wait(&status);", "printf(\"C %d\\n\", WEXITSTATUS(status));")],
    working: ["A is printed by the only process there is. fflush() empties the buffer, so the child gets no copy of it.", "fork() returns 0 in the child: it prints B and ends with 3.", "In the parent fork() returns a positive number, so it skips the if and waits until the child has ended.", "Then it prints C 3. The order is certain, because of wait():", code("A", "B", "C 3")],
    watch: ["Without fflush(), output to a file can appear twice: the child copies the full buffer.", "Reading status directly. Use WIFEXITED() and WEXITSTATUS().", "Forgetting exit() after a failed exec()."],
  }),
  topic("Pipes and signals", "pipefig fdtable prodcons", [
    ["Read and write end", t`\texttt{fd[0]} \to \text{read}, \quad \texttt{fd[1]} \to \text{write}`, "after pipe(fd)"],
  ], [
    ["In which order: pipe() or fork()?", "pipe() first, so that both processes have the ends."],
    ["Why must unused ends be closed?", "A reader sees the end only when all write ends are closed. One that is still open somewhere lets it wait forever."],
    ["What does dup2(fd[1], 1) do?", "From now on descriptor 1 (standard output) is the write end of the pipe."],
    ["What happens when a process writes into a pipe nobody can read?", "It gets SIGPIPE, which ends it by default. If that is ignored, write() fails with EPIPE."],
    ["What happens when a pipe is full?", "write() waits until somebody has read something."],
    ["Which two signals cannot be caught?", "SIGKILL and SIGSTOP."],
    ["What may a signal handler do?", "Little: set a variable (volatile sig_atomic_t) or call functions that are safe there. printf() is not."],
  ], "", "pipe dup dup2 redirect ipc interprocess communication signal sigpipe sigint handler sigaction close end read write shared memory fifo popen", {
    idea: ["A pipe is a small buffer in the kernel with two ends. What one process writes into fd[1], another one reads from fd[0].", fig("pipefig"), "After fork() both processes have both ends open. Each closes the one it does not use. dup2() puts an end in the place of standard input or output, and the program that exec() starts notices nothing."],
    steps: ["pipe() for each connection, before fork().", "In each child: dup2() the needed end to 0 or 1, then close all pipe descriptors, then exec().", "In the parent: close all ends it does not use.", "Wait for the children only after the ends are closed.", "Signals: set up a handler with sigaction(), keep it short."],
    ask: ["Run ls | wc from a C program."],
    working: [code("int fd[2];", "pipe(fd);", "if (fork() == 0) {            /* ls */", "    dup2(fd[1], 1);", "    close(fd[0]);", "    close(fd[1]);", "    execlp(\"ls\", \"ls\", NULL);", "    exit(1);", "}"), "The first child writes into the pipe instead of on the screen. The second one reads from it:", code("if (fork() == 0) {            /* wc */", "    dup2(fd[0], 0);", "    close(fd[0]);", "    close(fd[1]);", "    execlp(\"wc\", \"wc\", NULL);", "    exit(1);", "}"), "The parent needs neither end. If it kept fd[1] open, wc would wait forever:", code("close(fd[0]);", "close(fd[1]);", "wait(NULL);", "wait(NULL);")],
    watch: ["wc never ends: some process still has the write end open.", "Swapping the arguments: dup2(old, new) makes new a copy of old.", "Two pipes, both processes read first: each waits for the other."],
  }),
  topic("Threads and synchronisation", "racetab mutexfig prodcons deadfig", [
    ["Speed-up (Amdahl)", t`S = \frac{1}{(1 - p) + \frac{p}{n}}`, "p: part that can run at the same time, n: number of threads"],
    ["Semaphore", t`\text{sem\_wait}: s > 0 \Rightarrow s - 1, \qquad \text{sem\_post}: s + 1`, "wait blocks while s is 0"],
    ["Bounded buffer", t`\text{empty} + \text{full} = N`, "when nobody is in between two steps"],
  ], [
    ["What do the threads of a process share?", "Globals, heap, code and open files. Each has its own stack and registers."],
    ["Why is count++ not safe with threads?", "It is three steps: read, add, write. Another thread can come in between."],
    ["What is a critical section?", "Code that only one thread at a time may run, because it uses shared data."],
    ["What does pthread_join() do?", "It waits for a thread and takes its result: like wait() for processes."],
    ["Which four conditions does a deadlock need?", "Mutual exclusion, hold and wait, no preemption, and a circle of waiting. Without one of them there is none."],
    ["What is the simplest way to avoid deadlock with two locks?", "All threads take them in the same order."],
    ["What is the difference between a mutex and a semaphore?", "A mutex belongs to the thread that locked it. A semaphore is a counter that any thread may raise."],
  ], "amdahl", "thread pthread mutex lock unlock semaphore race condition critical section deadlock synchronisation synchronization concurrent concurrency join shared producer consumer condition variable atomic starvation", {
    idea: ["Threads are several flows of control in one process. They share the memory, so they work together easily, and disturb each other easily.", fig("racetab"), "The result of a race depends on luck. A mutex lets only one thread into the critical section.", fig("mutexfig")],
    steps: ["List what is shared: globals, heap, everything a pointer was passed to.", "Find each place that reads and then writes it.", "Protect all those places with the same mutex; keep them short.", "Waiting for something to happen: a semaphore, not a loop that keeps asking.", "Several locks: always in the same order, and unlock on every way out."],
    ask: ["Producer and consumer share a buffer with 5 places. Which semaphores are needed, and in which order are they used?"],
    working: ["empty counts empty places and starts with 5. full counts items and starts with 0. mutex protects the buffer and starts with 1.", code("/* producer */            /* consumer */", "sem_wait(&empty);         sem_wait(&full);", "sem_wait(&mutex);         sem_wait(&mutex);", "put(item);                item = get();", "sem_post(&mutex);         sem_post(&mutex);", "sem_post(&full);          sem_post(&empty);"), "If the producer took mutex first and then waited for empty with a full buffer, the consumer could never get mutex: a deadlock. So the counting semaphore always comes first."],
    watch: ["Passing the address of a loop variable to several threads: all of them see it change.", "Returning from inside of a critical section without unlocking.", "Locking for reading as well: a reader may see half of a change."],
  }),
  topic("Networks: layers and addresses", "layers encapsul ipbits handshake", [
    ["Network address", t`\text{network} = \text{IP} \ \&\ \text{mask}`, "bit by bit; all host bits are 0"],
    ["Broadcast address", t`\text{broadcast} = \text{network} \ |\ \sim\!\text{mask}`, "all host bits are 1"],
    ["Hosts in a network /n", t`2^{32 - n} - 2`, "without network and broadcast address"],
    ["Time to send", t`t = \frac{L}{R} + \frac{d}{v}`, "L bits, R bit/s, d distance, v speed of the signal"],
    ["Throughput with a window", t`R \le \frac{W}{RTT}`, "W: bytes on the way at the same time"],
  ], [
    ["Which address does each layer use?", "Link: MAC address. Network: IP address. Transport: port."],
    ["What is the difference between TCP and UDP?", "TCP has connections, brings everything in order and repeats what was lost. UDP sends single datagrams without any of that, with less effort."],
    ["What does DNS do?", "It turns names into IP addresses."],
    ["What does ARP do?", "It finds the MAC address for an IP address in the same local network."],
    ["What does a router do with a packet?", "It looks up the destination in its table, takes the entry with the longest matching prefix, lowers the TTL by 1 and passes it on."],
    ["Which address ranges are private?", "10.0.0.0/8, 172.16.0.0/12 and 192.168.0.0/16."],
    ["What does NAT do?", "It lets many private addresses use one public one, and tells the connections apart by their ports."],
  ], "subnet hosts netdelay", "network internet protocol layer tcp udp ip address subnet mask cidr router routing port dns arp ethernet mac packet segment frame datagram http handshake broadcast host nat ttl bandwidth latency", {
    idea: ["Each layer solves one problem and uses the layer below it. Going down, each one puts its header in front of the data; at the other end they are taken off again.", fig("encapsul"), "An IPv4 address has 32 bits. The mask says how many of them name the network; the rest names the computer in it.", fig("ipbits")],
    steps: ["/n means n network bits. Mask: n ones, then zeros.", "Find the byte in which the border lies. The block size there is 256 \u2212 mask byte.", "Network: round that byte down to a multiple of the block size, later bytes are 0.", "Broadcast: the next network minus 1.", "Hosts: 2^(32\u2212n) \u2212 2, from network + 1 to broadcast \u2212 1."],
    ask: ["A computer has the address 192.168.5.130/26. Find mask, network, broadcast and the number of hosts. Is 192.168.5.190 in the same network?"],
    working: ["26 = 8 + 8 + 8 + 2, so two bits of the last byte belong to the network:", x(t`\text{mask} = 255.255.255.192 \quad (1100\,0000_2 = 192)`), x(t`\text{block size} = 256 - 192 = 64: \quad 0,\ 64,\ 128,\ 192`), "130 lies between 128 and 191:", x(t`\text{network} = 192.168.5.128, \qquad \text{broadcast} = 192.168.5.191`), x(t`\text{hosts} = 2^{32-26} - 2 = 62`), "190 also lies between 128 and 191, so it is the same network, and no router is needed."],
    watch: ["Forgetting to subtract 2 for network and broadcast.", "Kilobit and kilobyte: rates are in bits, sizes in bytes.", "A port number is not a part of the IP address: it belongs to TCP or UDP."], explore: "subnet",
  }),
  topic("Socket programming", "sockcalls handshake", [
    ["A connection", t`(\text{IP}_1, \text{port}_1, \text{IP}_2, \text{port}_2)`, "all four together tell connections apart"],
    ["Network byte order", t`\text{0x1F90} \ \to\ \text{1F, then 90}`, "the high byte first (big endian), whatever the computer uses: htons()"],
  ], [
    ["Which calls does a TCP server make?", "socket(), bind(), listen(), accept(), then read() and write(), close()."],
    ["Which calls does a TCP client make?", "socket(), connect(), then write() and read(), close()."],
    ["What does accept() return?", "A new descriptor for this one connection. The listening socket stays open for the next one."],
    ["Why htons() and ntohs()?", "Networks send the highest byte first; many computers store it last."],
    ["Does one write() arrive as one read()?", "Not necessarily. TCP is a stream of bytes without borders: the program has to find the ends of messages, such as a line end."],
    ["How does a server handle several clients at once?", "With a thread or a process for each connection."],
    ["What does getaddrinfo() do?", "It turns a name and a service into addresses that connect() or bind() can use."],
  ], "", "socket bind listen accept connect client server getaddrinfo port htons ntohs sockaddr stream localhost http request response send recv", {
    idea: ["A socket is a descriptor that leads into the network. Once a connection stands, it is used like a file, in both directions.", fig("sockcalls"), "The server waits on a known port. For every client, accept() gives another descriptor, and a thread takes care of it."],
    steps: ["Server: getaddrinfo() with AI_PASSIVE, socket(), bind(), listen().", "Loop: accept(), start a thread with the new descriptor, detach it.", "Client: getaddrinfo() with name and port, socket(), connect().", "Agree on a protocol: where does a message end?", "Handle the end: read() returns 0 when the other side has closed."],
    ask: ["Write the main loop of a server that serves many clients with threads. What has to be watched?"],
    working: [code("while (1) {", "    int fd = accept(listening, NULL, NULL);", "    if (fd < 0) {", "        continue;", "    }", "    int *arg = malloc(sizeof(int));", "    *arg = fd;", "    pthread_t id;", "    pthread_create(&id, NULL, serve, arg);", "    pthread_detach(id);", "}"), "Each thread needs its own copy of the descriptor. With &fd, all threads would look at the same variable, which the next accept() changes.", code("void *serve(void *arg) {", "    int fd = *(int *)arg;", "    free(arg);", "    /* read requests, write answers */", "    close(fd);", "    return NULL;", "}"), "Without close(fd) the server runs out of descriptors. SIGPIPE should be ignored, or a client that goes away ends the whole server."],
    watch: ["Forgetting htons() for the port.", "\"Address already in use\" after a restart: set SO_REUSEADDR before bind().", "Expecting a whole message from one read()."],
  }),
  topic("Virtual memory", "vaddr ptable2 tlbflow procmem", [
    ["Parts of an address", t`\text{page} = \left\lfloor \frac{VA}{P} \right\rfloor, \qquad \text{offset} = VA \bmod P`, "P: page size"],
    ["Physical address", t`PA = \text{frame} \cdot P + \text{offset}`, "the offset is not translated"],
    ["Entries of a page table", t`2^{\,\text{address bits} - \log_2 P}`, "for one level"],
    ["Effective access time", t`t = h\,(t_{TLB} + t_m) + (1 - h)(t_{TLB} + 2t_m)`, "h: hit rate of the TLB, one-level table"],
    ["With page faults", t`t = (1 - p)\,t_m + p\,t_{fault}`, "p: share of accesses that fault"],
  ], [
    ["What is virtual memory good for?", "Each process has its own address space, protected from the others. Programs can use more than there is, and pages can be shared."],
    ["What does the TLB do?", "It remembers the latest translations, so that the page table does not have to be read each time."],
    ["What happens at a page fault?", "The kernel looks for the page on the disk, takes a free frame (or empties one), loads it, corrects the table and repeats the instruction."],
    ["Why page tables with several levels?", "Tables for parts of the address space that nobody uses do not have to exist."],
    ["What is thrashing?", "The pages in use do not fit into memory. The system is busy loading them again and again."],
    ["What does the dirty bit tell?", "The page was changed and has to be written back before its frame is used for something else."],
    ["What is copy-on-write?", "After fork() both processes use the same pages, until one writes. Only then the page is copied."],
  ], "vtrans ptsize eat lru", "virtual memory page paging table frame offset tlb translation fault physical address replacement lru fifo thrashing dirty swap segment mmap", {
    idea: ["Every process believes that it has the memory for itself. Its addresses are virtual; at each access they are translated page by page.", fig("vaddr"), "Only the page number changes, the offset stays. The TLB remembers translations. If a page is not in memory, the kernel loads it: a page fault, thousands of times slower than an access."],
    steps: ["Offset bits: log\u2082 of the page size. With 4 KB these are 12 bits, or three hexadecimal digits.", "The rest of the address is the page number.", "Look it up in the table. Not valid: page fault.", "Put the frame number in front of the offset.", "Sizes: number of entries = 2^(page number bits), times the size of an entry."],
    ask: ["Virtual addresses have 32 bits, pages 4 KB, entries 4 bytes. Translate 0x00003A7C if page 3 is in frame 0x1F. How large is the page table?"],
    working: [x(t`4\,\mathrm{KB} = 2^{12} \ \Rightarrow\ \text{offset: 12 bits, the last three digits}`), x(t`\text{0x00003A7C}: \quad \text{page} = \text{0x3}, \quad \text{offset} = \text{0xA7C}`), "Put the frame in front of the offset:", x(t`PA = \text{0x1F} \cdot 2^{12} + \text{0xA7C} = \text{0x1FA7C}`), x(t`\text{entries} = 2^{32-12} = 2^{20}, \qquad \text{size} = 2^{20} \cdot 4 = 4\,\mathrm{MB}`), "4 MB for each process, although most of it is empty. That is why real tables have several levels."],
    watch: ["Translating the offset as well.", "KB, MB: here 1024 and 1024\u00b2.", "A TLB miss is not a page fault: the page can still be in memory."], explore: "paging",
  }),
  topic("File systems", "inodefig linkfig", [
    ["Blocks of a file", t`\left\lceil \frac{\text{size}}{B} \right\rceil`, "B: block size"],
    ["Block of a byte", t`\text{block} = \left\lfloor \frac{\text{offset}}{B} \right\rfloor`, "counted from 0"],
    ["Pointers in a block", t`n = \frac{B}{\text{size of a pointer}}`, "for indirect blocks"],
    ["Largest file", t`(12 + n + n^2 + n^3) \cdot B`, "12 direct, one single, double and triple indirect pointer"],
  ], [
    ["What is in an inode?", "Type, permissions, owner, size, times, number of links, and the pointers to the blocks. Not the name."],
    ["Where is the name of a file?", "In the directory: a list of names with their inode numbers."],
    ["What is the difference between a hard and a symbolic link?", "A hard link is another name for the same inode. A symbolic link is a file of its own that contains a path."],
    ["When are the blocks of a file released?", "When no name leads to the inode any more and no process has the file open."],
    ["What is internal fragmentation?", "The space at the end of the last block that the file does not fill."],
    ["What is journaling?", "Changes are written to a log first, so that the file system can be repaired after a crash."],
  ], "inode blocks", "file system inode block directory hard link symbolic symlink indirect pointer journal fragmentation fat superblock mount disk sector allocation", {
    idea: ["A file is an inode: a small record with everything about the file except its name, and with pointers to its blocks. Names are in directories.", fig("inodefig"), "Small files need only the direct pointers. For larger ones, a block full of pointers is put in between, once, twice or three times.", fig("linkfig")],
    steps: ["Pointers in a block: n = block size / size of a pointer.", "Block of a byte: offset / block size, rounded down.", "Below 12: direct. Then n more: single indirect. Then n\u00b2 more: double indirect.", "Accesses to read it: the data block and one for each level in between.", "Largest file: (12 + n + n\u00b2 + n\u00b3) \u00b7 B."],
    ask: ["Blocks have 4 KB, pointers 4 bytes, the inode 12 direct pointers. Which pointer leads to byte 5 000 000? How many blocks have to be read if the inode is in memory?"],
    working: [x(t`n = \frac{4096}{4} = 1024`), x(t`\text{block} = \left\lfloor \frac{5\,000\,000}{4096} \right\rfloor = 1220`), "Blocks 0 to 11 are direct, 12 to 1035 single indirect. 1220 is beyond that:", x(t`1220 - 12 - 1024 = 184 \ < \ 1024^2 \quad \Rightarrow \ \text{double indirect}`), "It is entry 184 of the first second-level block. To read: the first pointer block, the second pointer block, the data. Three blocks."],
    watch: ["Counting blocks from 1.", "Thinking that the name is in the inode: with two hard links there are two names.", "Deleting a.txt makes a symbolic link to it useless, a hard link stays whole."],
  }),
  topic("Secure and defensive programming", "procmem pointers", [
    ["Safe limit", t`\text{snprintf}(b, \text{sizeof}(b), \dots) < \text{sizeof}(b)`, "if the result is larger, the text was cut"],
  ], [
    ["What is a buffer overflow?", "Writing beyond the end of an array. It can overwrite other variables or the return address."],
    ["Why is gets() never used?", "It cannot know how much room there is. fgets() gets the size."],
    ["What is wrong with printf(input)?", "The input is taken as a format: %x reads the stack, %n even writes. Right: printf(\"%s\", input)."],
    ["What does \"check then use\" mean as a mistake?", "Between checking a file and opening it, somebody can exchange it. Open it, then check the open file."],
    ["Why is system() with input from users dangerous?", "The shell interprets it: \"x; rm -rf ~\" runs a second command. exec() with a list of arguments does not."],
    ["What does least privilege mean?", "A program gets only the rights it needs, and gives them up as soon as it can."],
    ["Why check the result of malloc()?", "It can be NULL, and writing there ends the program or worse."],
  ], "", "security secure defensive buffer overflow gets fgets snprintf strncpy format string injection privilege validate check integer canary aslr", {
    idea: ["All input can be wrong, by accident or on purpose: arguments, files, the environment, the network. C checks nothing by itself.", fig("procmem"), "On the stack, arrays lie near return addresses. Writing beyond an array can therefore change where the program goes on."],
    steps: ["Mark every place where something comes in from outside.", "Check its length and its form before it is used.", "Pass the size to each function that writes into a buffer.", "Check the result of every call that can fail.", "Release memory, files and locks on each way out, also after errors."],
    ask: ["What is wrong here?", code("void greet(char *name) {", "    char line[32];", "    sprintf(line, \"Hello %s\", name);", "    printf(line);", "}")],
    working: ["\"Hello \" has 6 characters and the end one more, so names with more than 25 characters write beyond line. That is a buffer overflow.", "printf(line) uses the name as a format. A name such as %n%n%n lets the program write into memory.", "Give the size, and use a fixed format:", code("void greet(const char *name) {", "    char line[32];", "    int n = snprintf(line, sizeof(line), \"Hello %s\", name);", "    if (n < 0 || n >= (int)sizeof(line)) {", "        fprintf(stderr, \"name too long\\n\");", "        return;", "    }", "    printf(\"%s\\n\", line);", "}")],
    watch: ["strncpy() does not write a 0 if the text is too long.", "a + b > limit can overflow itself. Test a > limit \u2212 b.", "atoi() cannot tell \"0\" from \"abc\": use strtol() and look at where it stopped."],
  }),
] };
