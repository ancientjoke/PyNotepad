// The topics of CSSE2310 in depth. See depth-2300.js for the form.

const t = String.raw, x = (tex) => ({ tex }), fig = (id) => ({ fig: id }), table = (...rows) => ({ table: rows }), code = (...lines) => ({ code: lines.join("\n") });

export const DEPTH_2310 = [
  { // Shell, commands, scripts
    week: "1 and 5",
    parts: [
      ["What the shell does with a line", fig("ishellrun"), "The order explains many puzzles. Variables are replaced before the program starts, so the program sees only the result. If a variable is empty and has no quotes, the word is missing altogether:", code("dir=\"My Files\"", "rm $dir      # two words: My and Files", "rm \"$dir\"    # one word"), "Single quotes keep everything as it is, double quotes still replace $ and `...`."],
      ["Streams and redirection", "Every program starts with three open files. The shell connects them before the program runs; the program does not notice.", fig("iredir"), table(["Write", "Meaning"], ["cmd > f", "output into f, which is emptied first"], ["cmd >> f", "append"], ["cmd < f", "input from f"], ["cmd 2> f", "errors into f"], ["a | b", "output of a is input of b"], ["cmd > /dev/null 2>&1", "throw everything away"])],
      ["Tools that fit together", table(["Command", "Does"], ["grep -v '^#' f", "lines that do not begin with #"], ["cut -d: -f1", "the first field, : is the border"], ["sort -t, -k2 -n", "sort by the second field as numbers"], ["uniq -c", "count equal neighbours"], ["tr a-z A-Z", "exchange letters"], ["find . -name '*.c'", "files by name, in all folders"], ["wc -l", "count lines"]), "Regular expressions for grep: . any letter, * the one before any number of times, ^ begin, $ end, [a-z] one of these. Do not mix them up with the wildcards of the shell, where * alone means anything."],
      ["Scripts", code("#!/bin/bash", "if [ $# -ne 1 ]; then", "    echo \"Usage: $0 directory\" >&2", "    exit 1", "fi", "for f in \"$1\"/*.c; do", "    lines=$(wc -l < \"$f\")", "    if [ \"$lines\" -gt 100 ]; then", "        echo \"$f: $lines\"", "    fi", "done"), "$# is the number of arguments, $1 the first one, $? the last exit status, $(...) the output of a command. [ is a program, so it needs spaces around it. For numbers use -eq, -lt, -gt; for texts = and !=."],
      ["Permissions", fig("permbits"), t`Only one group of bits counts for you: that of the owner if you own the file, else that of the group, else that of the others. For a directory r lists the names, w creates and deletes entries, x lets you go through. To delete a file you need w on the directory, not on the file.`, x(t`\text{umask } 027: \quad 0666\ \&\ {\sim}027 = 0640 \ \text{(files)}, \quad 0777\ \&\ {\sim}027 = 0750 \ \text{(directories)}`)],
    ],
    uses: [["Log files", "grep ' 500 ' access.log | cut -d' ' -f1 | sort | uniq -c | sort -rn | head shows who gets the most errors from a web server."], ["Automatic tests", "Run a program with prepared input, compare with diff, use the exit status: that is how assignments are marked."]],
    more: [
      { ask: ["/etc/passwd has lines such as ann:x:1001:100:Ann Lee:/home/ann:/bin/bash. Which login shells are used, and how often?"], working: ["The shell is field 7, the border is a colon:", code("cut -d: -f7 /etc/passwd | sort | uniq -c | sort -rn"), "sort first, because uniq only sees neighbours; the second sort puts the largest number on top."] },
      { ask: ["A file has the permissions -rw-r-----, belongs to ann and the group staff. May bob, who is in staff, write to it? May he delete it?"], working: ["bob is not the owner, but in the group: r-- counts. He may read, but not write.", "Deleting is a change of the directory: with w and x on the directory he may delete it, although he may not write to the file."] },
    ],
  },
  { // C: pointers, arrays, strings
    week: "1 to 3",
    parts: [
      ["Memory of a program", fig("istackframes"), "Three places, three lifetimes: globals live as long as the program, locals until their function returns, malloc() blocks until free().", table(["", "Stack", "Heap"], ["Who releases it", "automatically at return", "you, with free()"], ["Size", "small, some MB", "large"], ["Size known", "when compiling (mostly)", "while running"], ["Typical mistake", "address used after return", "leak, double free"])],
      ["Pointers", "Read declarations from the inside out: int *p is a pointer to int; char **argv a pointer to pointers to char; int (*f)(int) a pointer to a function. Three uses: let a function change something, avoid copying large things, build structures that grow.", code("void swap(int *a, int *b) {", "    int old = *a;", "    *a = *b;", "    *b = old;", "}", "/* call: swap(&x, &y); */"), "p->name is short for (*p).name."],
      ["Arrays", fig("iarrays2"), "a[i] is only another way to write *(a + i). Passed to a function, an array becomes a pointer to its first element: the length has to go along as another parameter."],
      ["Strings", "Strings are the source of most errors in C. Three rules: there is a byte 0 at the end; there must be room for it; the functions of string.h trust you completely.", table(["Function", "Watch out"], ["strlen(s)", "counts without the 0, walks through the whole string"], ["strcpy(d, s)", "does not check the size of d"], ["strncpy(d, s, n)", "no 0 if s has n or more letters"], ["strcmp(a, b)", "0 means equal"], ["strdup(s)", "malloc inside: free it"], ["strtok(s, \" \")", "changes s, remembers its place"])],
      ["The heap", fig("iheapstates"), "A growing array: when it is full, double its size. That way n elements are copied only about 2n times in total.", code("if (count == size) {", "    size *= 2;", "    int *more = realloc(list, size * sizeof(int));", "    if (more == NULL) {", "        free(list);", "        exit(1);", "    }", "    list = more;", "}", "list[count++] = value;")],
      ["Structs", fig("istruct"), "A struct is copied when it is assigned or passed. For large ones pass a const pointer."],
    ],
    uses: [["Reading lines of any length", "getline() and the growing array above are the same idea."], ["Linked lists, trees, hash tables", "All are structs with pointers to each other, made with malloc()."]],
    more: [
      { ask: ["What does this print?", code("int a[] = {10, 20, 30, 40};", "int *p = a + 1;", "printf(\"%d %d %d\\n\", *p, *(p + 2), p[-1]);", "printf(\"%zu\\n\", sizeof(a) / sizeof(a[0]));")], working: ["p points to a[1], so *p is 20, *(p + 2) is a[3] = 40, and p[-1] is a[0] = 10.", "sizeof(a) is 16 bytes, sizeof(a[0]) is 4: the array has 4 elements.", code("20 40 10", "4")] },
      { ask: ["Find the mistake:", code("char *greet(const char *name) {", "    char text[50];", "    sprintf(text, \"Hi %s\", name);", "    return text;", "}")], working: ["text is a local array: it is gone when the function returns. The caller gets a pointer to memory that will be used for something else. Also, a long name overflows it.", "Ask for memory of the right size on the heap:", code("char *greet(const char *name) {", "    size_t size = strlen(name) + 4;   /* \"Hi \" and the 0 */", "    char *text = malloc(size);", "    if (text != NULL) {", "        snprintf(text, size, \"Hi %s\", name);", "    }", "    return text;", "}"), "The caller has to free() it."] },
    ],
  },
  { // Building and debugging C
    week: "1 to 4",
    parts: [
      ["Four steps", fig("gccsteps"), table(["Step", "Look at it with", "Typical message"], ["Preprocessor", "gcc -E", "No such file or directory"], ["Compiler", "gcc -S", "error: expected ';'"], ["Assembler", "gcc -c", ""], ["Linker", "gcc", "undefined reference to 'f'"])],
      ["Declaring and defining", "A declaration tells the compiler what something looks like, a definition creates it. A header has declarations, the .c file definitions. Exactly one definition in the whole program:", fig("ilinking"), code("/* stack.h */", "#ifndef STACK_H", "#define STACK_H", "void push(int value);", "int pop(void);", "#endif"), "static in front of a function hides it from other files: use it for everything that is not in the header."],
      ["make", "A rule says: target, what it depends on, and the command. make compares the times of the files and works through the tree from below.", fig("makedeps"), code("CC = gcc", "CFLAGS = -Wall -Wextra -g", "OBJS = main.o stack.o", "", ".PHONY: all clean", "all: calc", "calc: $(OBJS)", "\t$(CC) $(CFLAGS) -o $@ $^", "%.o: %.c stack.h", "\t$(CC) $(CFLAGS) -c $<", "clean:", "\trm -f calc $(OBJS)"), "$@ is the target, $^ all dependencies, $< the first one."],
      ["gdb and valgrind", table(["gdb", "Does"], ["break file.c:42", "stop there"], ["run args", "start"], ["next, step", "one line; step goes into functions"], ["print x, print *p", "show a value"], ["bt", "how did we get here"], ["watch x", "stop when x changes"]), "valgrind --leak-check=full ./prog finds reads and writes outside of blocks, values that were never set, and memory that was not freed. Work on the first message first."],
      ["Version control", "svn update before you start, svn status and svn diff before you commit, small commits with a message that tells why. svn add for new files; compiled files do not belong in the repository."],
    ],
    uses: [["Large projects", "The Linux kernel has some 30 000 .c files. Without make every change would mean hours of compiling."], ["Core dumps", "A program that crashed can be opened later: gdb prog core, then bt."]],
    more: [
      { ask: ["Building prog from main.c and list.c gives: multiple definition of 'count'. list.h contains the line int count = 0; and both files include it. Why, and what is right?"], working: ["The preprocessor copies the header into both files, so both define count. The linker finds two.", "Declare it in the header, define it in one file:", code("/* list.h */", "extern int count;", "", "/* list.c */", "int count = 0;"), "Better still: no global at all, but a function that returns the value."] },
    ],
  },
  { // Files and system calls
    week: "3 and 6",
    parts: [
      ["Two worlds", "The processor has two modes. In user mode a program may only calculate and use its own memory. Everything else needs the kernel: a system call saves the registers, switches the mode, checks the arguments, does the work, and comes back. That costs some 100 ns, so one should not do it for each byte.", table(["", "System calls", "C library"], ["Functions", "open, read, write, close", "fopen, fgets, fprintf, fclose"], ["Handle", "int descriptor", "FILE *"], ["Buffer", "none", "about 4 to 8 KB"], ["Good for", "pipes, sockets, exact control", "text, many small pieces"])],
      ["The way of a byte", fig("ibuffering"), "Consequence: a program that crashes loses what is still in the stdio buffer. Before fork() call fflush(), or both processes write the same buffer."],
      ["Descriptors", fig("fdtable"), "open() returns the smallest free number. That is why this redirects the output: close(1), then open() gives 1. dup2() does it in one step.", fig("isharedfd")],
      ["Errors", "Nearly every system call returns −1 on failure and puts the reason into errno. Look at errno only after a failure, and at once: the next call may change it.", code("int fd = open(name, O_RDONLY);", "if (fd < 0) {", "    fprintf(stderr, \"%s: %s\\n\", name, strerror(errno));", "    exit(2);", "}")],
      ["Reading correctly", "read() may return less than asked for: at the end of the file, from a pipe or a socket whatever has arrived. 0 means the end, not an empty line. fgets() keeps the \\n; if it is missing, the line was longer than the buffer (or the last one)."],
    ],
    uses: [["Databases", "They call fsync() before they say \"saved\", so that a power cut loses nothing."], ["cp", "Copying with a buffer of 1 byte needs a million system calls for each MB, with 64 KB only 16."]],
    more: [
      { ask: ["What does this print on the screen, and what into a file?", code("printf(\"one \");", "write(1, \"two \", 4);", "printf(\"three\\n\");")], working: ["printf() writes to the buffer, write() goes directly to the kernel. The buffer is written at the end of the line (screen) or at the end of the program (file).", code("two one three"), "The same in both cases here: \"two\" is always first. With fflush(stdout) after the first printf() the order would be one two three."] },
      { ask: ["A file is opened for reading, then fork(). The child reads 100 bytes, then the parent 50. Which bytes does the parent get? What if each had opened the file itself?"], working: ["Parent and child share one open file entry with one offset. The child moves it to 100, so the parent gets the bytes 100 to 149.", "With two calls of open() there are two entries: each starts at 0, and the parent gets 0 to 49."] },
    ],
  },
  { // Processes
    week: "5 and 6",
    parts: [
      ["What a process is", "A running program with everything that belongs to it: memory, registers, open files, number (PID), parent, user, current directory. The kernel changes between processes many times a second (context switch): save registers, load others, change the page table.", fig("pstate")],
      ["fork()", "One call, two returns. The child gets a copy of the memory, but nothing is really copied until somebody writes:", fig("icow"), t`Draw the tree if there are several forks. Without an if, n calls make $2^n$ processes. In if (fork() && fork()) the child of the first call stops at once, since its result is 0.`],
      ["exec()", "Loads another program into the same process. PID, open files, and the current directory stay; code, data, and stack are new. The letters: l list of arguments, v array, p search in PATH. The first argument is by custom the name of the program, the last one NULL.", code("char *args[] = {\"ls\", \"-l\", NULL};", "execvp(args[0], args);", "perror(\"exec\");   /* only reached if it failed */", "_exit(127);")],
      ["wait() and what remains", fig("ilifecycle"), table(["Macro", "Tells"], ["WIFEXITED(s)", "ended by exit() or return?"], ["WEXITSTATUS(s)", "the exit status, 0 to 255"], ["WIFSIGNALED(s)", "ended by a signal?"], ["WTERMSIG(s)", "which one"]), "The shell shows 128 + the number of the signal: 139 is 128 + 11, a segmentation fault."],
      ["Signals", fig("isigdelivery"), table(["Signal", "Comes from", "Default"], ["SIGINT (2)", "Ctrl-C", "end"], ["SIGKILL (9)", "kill -9", "end, cannot be caught"], ["SIGSEGV (11)", "wrong memory access", "end with core"], ["SIGPIPE (13)", "writing to a closed pipe", "end"], ["SIGTERM (15)", "kill", "end"], ["SIGCHLD (17)", "a child has ended", "ignored"]), "Set up handlers with sigaction(). With SA_RESTART interrupted system calls go on by themselves, otherwise they return −1 with errno = EINTR."],
    ],
    uses: [["Shell", "Read a line, fork, exec in the child, wait in the parent. With & at the end: do not wait."], ["Browser", "Each tab is a process: if one crashes, the others live on."]],
    more: [
      { ask: ["How many lines does this print, and how many processes are there in the end?", code("fork();", "if (fork() == 0) {", "    fork();", "}", "printf(\"x\\n\");")], working: ["After the first fork(): 2 processes. Each calls the second one: 4, two of them are new children.", "Only these 2 children go into the if and fork again: 2 more.", "6 processes, each prints one line: 6 lines."] },
      { ask: ["Write a function that runs a program and returns its exit status, or −1."], working: [code("int run(char **args) {", "    pid_t pid = fork();", "    if (pid < 0) {", "        return -1;", "    }", "    if (pid == 0) {", "        execvp(args[0], args);", "        _exit(127);", "    }", "    int status;", "    if (waitpid(pid, &status, 0) < 0 || !WIFEXITED(status)) {", "        return -1;", "    }", "    return WEXITSTATUS(status);", "}"), "_exit() instead of exit() in the child: exit() would write the copied stdio buffer of the parent a second time."] },
    ],
  },
  { // Pipes and signals
    week: "7",
    parts: [
      ["A pipe is a buffer in the kernel", "One end to write, one to read, bytes come out in the order in which they went in. It holds 64 KB on Linux.", table(["Situation", "What happens"], ["read, pipe empty, a writer exists", "waits"], ["read, pipe empty, no writer left", "returns 0: the end"], ["write, pipe full", "waits"], ["write, no reader left", "SIGPIPE, or EPIPE"])],
      ["The recipe", fig("ipipesteps"), "Rule: after dup2() close both original descriptors in the child; close both in the parent. Each forgotten write end means that somebody waits for an end that never comes."],
      ["Two directions", "A pipe goes one way. For questions and answers two are needed, and then a deadlock is possible: both wait for the other one, or both write into full pipes. After each question call fflush(), or it stays in the stdio buffer."],
      ["Other ways for processes to talk", table(["Way", "Good for"], ["Pipe", "related processes, stream of bytes"], ["Named pipe (mkfifo)", "processes that are not related"], ["Signal", "\"something happened\", no data"], ["Shared memory (mmap)", "large data, very fast, needs semaphores"], ["Socket", "also between computers"])],
    ],
    uses: [["Capture the output of a program", "One pipe, the child writes, the parent reads until 0: this is what popen() does."], ["Programs that play together", "An assignment classic: a hub starts players and talks with each over two pipes."]],
    more: [
      { ask: ["Start sort as a child, send it three lines, and let it write its result to the screen."], working: [code("int fd[2];", "pipe(fd);", "if (fork() == 0) {", "    dup2(fd[0], 0);", "    close(fd[0]);", "    close(fd[1]);", "    execlp(\"sort\", \"sort\", NULL);", "    _exit(127);", "}", "close(fd[0]);", "FILE *out = fdopen(fd[1], \"w\");", "fprintf(out, \"pear\\napple\\nfig\\n\");", "fclose(out);", "wait(NULL);"), "sort writes nothing before it has seen the end. fclose() writes the buffer and closes the last write end: only now does sort see the end. With wait() before fclose() both would wait forever."] },
    ],
  },
  { // Threads and synchronisation
    week: "8",
    parts: [
      ["Threads and processes", fig("ithreadmem"), table(["", "Process", "Thread"], ["Memory", "own", "shared"], ["Start", "fork(), slower", "pthread_create(), fast"], ["Wait for it", "waitpid()", "pthread_join()"], ["A crash", "only this one", "all of them"], ["Talking", "pipes, sockets", "variables with a mutex"]), code("pthread_t id;", "pthread_create(&id, NULL, work, &data);", "/* ... */", "void *result;", "pthread_join(id, &result);"), "The argument is a pointer. It must stay valid as long as the thread uses it."],
      ["Races", fig("iracetime"), "A race is a mistake even if the program works a million times. Every place where one thread writes and another one reads or writes the same data needs protection.", code("pthread_mutex_lock(&lock);", "count++;", "pthread_mutex_unlock(&lock);")],
      ["Semaphores", fig("isemtime"), table(["Start value", "Used as"], ["1", "mutex"], ["0", "signal: one thread waits until another has done something"], ["n", "n equal places: buffer, connections"])],
      ["Deadlock", fig("deadfig"), "All four conditions are needed, so break one: take all locks in the same order (no circle), or take them all at once (no hold and wait), or give up if the second one is taken (pthread_mutex_trylock). Starvation is something else: it goes on, but one of them never gets its turn."],
      ["How much faster?", t`If the share p of the work can be divided among n threads: $S = 1/((1-p) + p/n)$. With p = 90 % eight threads give 4.7 times the speed, and any number of them at most 10 times. Locks make it worse: under a lock only one works.`],
    ],
    uses: [["Web server", "One thread for each connection, or a pool of threads that take jobs from a queue."], ["User interfaces", "Long work goes into a thread of its own, so that the window still answers."]],
    more: [
      { ask: ["Two threads each run 1000 times: x = x + 1, without a lock, starting from 0. Which results are possible at the end?"], working: ["Largest: 2000, if they never disturb each other.", "Smallest: 2. A reads 0. B runs 999 times. A writes 1. Now B reads 1 for its last round. A runs its other 999 rounds. B writes 1 + 1 = 2.", "So everything from 2 to 2000. Running it is no proof of anything."] },
      { ask: ["Thread B may only start its second part after thread A has finished its first one. Solve it with a semaphore."], working: [code("sem_t ready;", "sem_init(&ready, 0, 0);     /* starts with 0 */", "", "/* thread A */            /* thread B */", "part1();                  other();", "sem_post(&ready);         sem_wait(&ready);", "                          part2();"), "If A is first, the semaphore is 1 and B goes on at once. If B is first, it waits. A mutex would not do: it must be unlocked by the thread that locked it."] },
    ],
  },
  { // Networks
    week: "9",
    parts: [
      ["Layers", fig("ipathlayers"), "Each layer uses only the service of the one below, and does not care how it works. So HTTP runs over cable and radio alike. On each link the frame is made anew; the IP packet inside stays, except for its TTL."],
      ["Addresses and masks", fig("ipbits"), t`Work with the byte in which the border lies. Block size = 256 − mask byte. Networks begin at multiples of the block size.`, fig("isplitnet"), table(["Prefix", "Mask", "Addresses", "Computers"], ["/24", "255.255.255.0", "256", "254"], ["/25", "255.255.255.128", "128", "126"], ["/26", "255.255.255.192", "64", "62"], ["/27", "255.255.255.224", "32", "30"], ["/30", "255.255.255.252", "4", "2"])],
      ["How a packet finds its way", "Is the destination in my own network (address AND mask)? Then ask for its MAC address with ARP and send directly. If not, send it to the router (default gateway). The router looks in its table and takes the entry with the longest matching prefix.", table(["Destination", "Goes to"], ["10.1.0.0/16", "port 1"], ["10.1.4.0/24", "port 2"], ["0.0.0.0/0", "port 3 (everything else)"]), "10.1.4.7 fits the first two; /24 is longer, so port 2."],
      ["TCP and UDP", fig("itcploss"), table(["", "TCP", "UDP"], ["Connection", "yes, handshake", "no"], ["Lost data", "repeated", "stays lost"], ["Order", "kept", "not sure"], ["Unit", "stream of bytes", "single datagrams"], ["Used for", "web, mail, ssh", "DNS, video calls, games"]), "A connection is closed by FIN and ACK in each direction. The side that closes first keeps the port for a while (TIME_WAIT)."],
      ["Names", fig("idnsart"), "Records: A IPv4 address, AAAA IPv6 address, CNAME another name, MX mail server, NS name server."],
      ["Time", t`Total = sending (size/rate) + travelling (distance/speed) + waiting in queues. With acknowledgements a sender can have only one window on the way: rate ≤ window/RTT. 64 KB at 200 ms are only 2.6 Mbit/s, however fast the line is.`],
    ],
    uses: [["At home", "NAT: all devices share one public address; the router tells the connections apart by their ports."], ["ping and traceroute", "traceroute sends packets with TTL 1, 2, 3 ...: each router at which it runs out answers and gives itself away."]],
    more: [
      { ask: ["A company has 172.16.8.0/22. How many addresses are these, which is the last one, and can it be divided into networks for 200, 100, 50 and 20 computers?"], working: [x(t`2^{32-22} = 1024 \ \text{addresses}: \quad 172.16.8.0 \ \text{to}\ 172.16.11.255`), "Begin with the largest, each gets the next power of two that is enough (computers + 2):", table(["Computers", "Prefix", "Network"], ["200", "/24", "172.16.8.0 to .8.255"], ["100", "/25", "172.16.9.0 to .9.127"], ["50", "/26", "172.16.9.128 to .9.191"], ["20", "/27", "172.16.9.192 to .9.223"]), "480 addresses are used, more than half are left."] },
      { ask: ["10 MB (10⁷ bytes) over 100 Mbit/s, 3000 km, signal speed 2 · 10⁸ m/s. When has the last bit arrived? What if TCP uses a window of 64 KB?"], working: [x(t`t = \frac{8\cdot10^7}{10^8} + \frac{3\cdot10^6}{2\cdot10^8} = 0.8 + 0.015 = 0.815\,\mathrm s`), t`RTT = 30 ms, so at most $65\,536\cdot8/0.03 = 17.5$ Mbit/s: about 4.6 s. The window decides, not the line.`] },
    ],
  },
  { // Socket programming
    week: "10 and 11",
    parts: [
      ["Server and client", fig("sockcalls"), "listen() makes the socket passive and sets how many connections may wait. accept() takes the next one and gives a new descriptor. The port of the server is known, the client gets any free one."],
      ["Getting an address", code("struct addrinfo hints, *info;", "memset(&hints, 0, sizeof(hints));", "hints.ai_family = AF_INET;", "hints.ai_socktype = SOCK_STREAM;", "int err = getaddrinfo(\"localhost\", \"8080\", &hints, &info);", "if (err) {", "    fprintf(stderr, \"%s\\n\", gai_strerror(err));", "    exit(1);", "}", "int fd = socket(AF_INET, SOCK_STREAM, 0);", "if (connect(fd, info->ai_addr, info->ai_addrlen) < 0) {", "    perror(\"connect\");", "    exit(1);", "}", "freeaddrinfo(info);"), "getaddrinfo() already takes care of the byte order. A server sets AI_PASSIVE, gives NULL as name, and calls bind() instead of connect(). Port \"0\" lets the system choose; getsockname() tells which one."],
      ["TCP has no messages", "Two write() calls can arrive as one read(), and one write() as several. The protocol has to say where a message ends: a line end, or a length in front. For lines, fdopen() makes a FILE * out of the socket; use two of them (dup() the descriptor), one to read and one to write."],
      ["Many clients", fig("iserverthreads"), "Every client gets a thread. Shared data (scores, names, counters) needs a mutex. A client that goes away must not end the server: ignore SIGPIPE and check what write() returns."],
      ["HTTP", fig("ihttpmsg"), table(["Method", "Means"], ["GET", "give me this, change nothing"], ["POST", "here is data"], ["PUT", "store it under this name"], ["DELETE", "remove it"])],
    ],
    uses: [["Test a server by hand", "nc localhost 8080, then type the request, with an empty line at the end."], ["Chat, games, web interfaces", "All the same pattern: accept, thread, read a line, answer."]],
    more: [
      { ask: ["A client sends \"HELLO\\n\" and then \"BYE\\n\". The server calls read(fd, buf, 100) once and gets 6 bytes, once 10 bytes, once 3 bytes. Explain."], working: ["TCP delivers bytes, not messages. 6 bytes: \"HELLO\\n\" came alone. 10 bytes: both were already there. 3 bytes: \"HEL\", the rest is still on its way.", "So the server must collect until it finds \\n, and keep what comes after it for the next message. fgets() on a FILE * does exactly this."] },
      { ask: ["Build the answer to a request for a page with the text \"Hi!\"."], working: [code("const char *body = \"Hi!\";", "fprintf(out, \"HTTP/1.1 200 OK\\r\\n\"", "        \"Content-Type: text/plain\\r\\n\"", "        \"Content-Length: %zu\\r\\n\"", "        \"\\r\\n%s\", strlen(body), body);", "fflush(out);"), "Without Content-Length the browser would not know when the text is over. Without fflush() nothing is sent."] },
    ],
  },
  { // Virtual memory
    week: "12",
    parts: [
      ["The idea", "Every program uses addresses from 0 upwards as if it were alone. The hardware translates each of them, page by page. Three things are gained: protection (nobody reaches foreign memory), sharing (one copy of the C library for all), and more memory than there is.", fig("vaddr")],
      ["What is in an entry", table(["Bit", "Meaning"], ["Valid / present", "the page is in memory"], ["Read, write, execute", "what is allowed"], ["Dirty", "was changed: write it back before throwing it out"], ["Referenced", "was used lately: helps to choose a victim"], ["Frame number", "where it is"]), "An access that is not allowed is a segmentation fault. One to a page that is allowed but not in memory is a page fault, which the kernel repairs."],
      ["Several levels", t`One table for 32 bits and 4 KB pages has $2^{20}$ entries: 4 MB for each process. With two levels only the parts that are used need tables.`, fig("iwalk2"), t`64-bit processors use four levels with 9 bits each: $4\cdot9+12 = 48$ bits.`],
      ["The TLB", fig("tlbflow"), t`Without it every access would need several more. A hit rate of 99 % is normal, since one entry covers 4096 bytes. Reach = entries × page size: 64 × 4 KB = 256 KB. For k levels: $t = h(t_{TLB}+t_m) + (1-h)(t_{TLB}+(k+1)t_m)$.`],
      ["Which page goes?", table(["Method", "Idea", "Remark"], ["FIFO", "the oldest", "simple; more memory can mean more faults"], ["LRU", "not used for the longest time", "good, but costly to do exactly"], ["Clock", "like FIFO, but a second chance for used ones", "what systems really do"], ["Optimal", "needed again the latest", "only to compare with"]), fig("ithrash")],
      ["What faults cost", t`A fault with an SSD takes 100 µs, a memory access 100 ns: a thousand times as much. If the average access should not become more than 10 % slower, at most one access in 10 000 may fault.`],
    ],
    uses: [["Starting a program", "Nothing is loaded at first. Each page comes when it is touched (demand paging)."], ["mmap()", "A file appears as memory; reading it is just using a pointer."]],
    more: [
      { ask: ["Addresses have 16 bits, pages 1 KB, 32 KB of memory. Page 0 is in frame 5, page 1 in frame 9, page 2 is not valid. Translate 0x05A3 and 0x0800. How many bits do page and frame number have?"], working: [t`1 KB = $2^{10}$: offset 10 bits, page number $16-10 = 6$ bits, frame number $\log_2(32) = 5$ bits.`, "0x05A3 = 0000 01|01 1010 0011: page 1, offset 0x1A3. Frame 9:", x(t`PA = 9\cdot1024 + \text{0x1A3} = \text{0x2400} + \text{0x1A3} = \text{0x25A3}`), "0x0800 = 0000 10|00 0000 0000: page 2, not valid. A page fault."] },
      { ask: ["TLB 2 ns, memory 80 ns, two-level table, TLB hit rate 97 %. One access in a million faults and takes 5 ms. How long is an average access?"], working: [x(t`t_{hit} = 82\,\mathrm{ns}, \qquad t_{miss} = 2 + 3\cdot80 = 242\,\mathrm{ns}`), x(t`t = 0.97\cdot82 + 0.03\cdot242 = 86.8\,\mathrm{ns}`), x(t`t_{total} \approx 86.8 + 10^{-6}\cdot5\cdot10^6 = 91.8\,\mathrm{ns}`)] },
    ],
  },
  { // File systems
    week: "13",
    parts: [
      ["What is on the disk", table(["Part", "Contains"], ["Superblock", "size, number of inodes, where everything is"], ["Bitmaps", "which blocks and inodes are free"], ["Inode table", "one record for each file"], ["Data blocks", "contents of files and directories"]), "A directory is just a file with a list of names and inode numbers. . is the directory itself, .. the one above."],
      ["From a path to the data", fig("ipathres"), "The kernel keeps names and inodes it has seen in memory, so the second time is much faster."],
      ["Where the blocks are", fig("inodefig"), fig("ifileranges"), t`With B the block size and n pointers in a block, byte p lies in block $b = \lfloor p/B\rfloor$. Direct if $b < 12$, single if $b < 12+n$, double if $b < 12+n+n^2$.`, "Newer file systems (ext4) store extents instead: \"500 blocks from here on\". One entry instead of 500."],
      ["Links", fig("linkfig"), table(["", "Hard link", "Symbolic link"], ["Is", "another name for the same inode", "a small file with a path"], ["Other file system", "not possible", "possible"], ["Original deleted", "file stays", "points into nothing"], ["To a directory", "not allowed", "allowed"]), "rm removes a name (the system call is unlink()). The blocks are free only when the last name is gone and nobody has the file open."],
      ["Crashes", "Creating a file changes several places: bitmap, inode, directory, data. A power cut in between leaves nonsense. A journal writes the plan first, then does it; after a crash it is either repeated or thrown away."],
      ["Space that gets lost", t`A file of 1 byte takes a whole block. On average half a block for each file is lost. Small blocks save space, large ones are faster and allow larger files.`],
    ],
    uses: [["A deleted log file still fills the disk", "The server has it open. Only when it is restarted, the blocks become free."], ["Backups with hard links", "Files that did not change are only linked: every backup looks complete and takes hardly any space."]],
    more: [
      { ask: ["Blocks of 1 KB, pointers of 4 bytes, 10 direct, one single, one double indirect. How large can a file be? How many blocks does a file of 500 KB need in total, with the pointer blocks?"], working: [x(t`n = \frac{1024}{4} = 256, \qquad 10 + 256 + 256^2 = 65\,802\ \text{blocks} = 64.3\,\mathrm{MB}`), "500 data blocks: 10 direct, 256 single, 234 are left for the double indirect one.", t`Pointer blocks: 1 (single) + 1 (double, first level) + $\lceil234/256\rceil = 1$ (second level) = 3.`, "503 blocks together, and the inode."] },
      { ask: ["How many blocks are read to get byte 0 of /a/b/c.txt, if only the inode of / is in memory and each directory fits into one block?"], working: ["Data of / (finds a), inode of a, data of a (finds b), inode of b, data of b (finds c.txt), inode of c.txt, first data block of c.txt.", "7 blocks, for a single byte. That is why the kernel keeps so much in memory."] },
    ],
  },
  { // Secure and defensive programming
    week: "13",
    parts: [
      ["Overflowing a buffer", fig("ioverflow"), "The attacker sends data that contains an address, or even code. Whoever controls the return address controls the program.", table(["Dangerous", "Better"], ["gets(s)", "fgets(s, size, stdin)"], ["strcpy(d, s)", "check strlen(s) < size first, or snprintf()"], ["sprintf(d, ...)", "snprintf(d, size, ...)"], ["scanf(\"%s\", s)", "scanf(\"%31s\", s) or fgets()"], ["system(cmd)", "fork() and execvp() with a list"])],
      ["Numbers that turn over", "int and size_t have an end. 200 000 · 30 000 does not fit into 32 bits: malloc() then gets a small number, and the loop writes far beyond it.", code("/* wrong if n is large */", "int *a = malloc(n * sizeof(int));", "", "/* right */", "if (n > SIZE_MAX / sizeof(int)) {", "    return NULL;", "}"), "Another trap: comparing int with size_t. −1 becomes the largest number there is."],
      ["Injection", "Whenever data is put into a language (shell, SQL, format strings, HTML), somebody can write a piece of the language into it.", code("char cmd[100];", "snprintf(cmd, sizeof(cmd), \"ls %s\", name);", "system(cmd);          /* name = \"x; rm -rf ~\" */", "", "execlp(\"ls\", \"ls\", \"--\", name, NULL);   /* safe */")],
      ["Check and use", fig("itoctou")],
      ["Defensive habits", "Check every return value. Set pointers to NULL after free(). Initialise variables. Make assumptions visible with assert() (for mistakes of the programmer, never for input). Turn on all warnings and treat them as errors: -Wall -Wextra -Werror. Test with -fsanitize=address, which finds most memory errors while the program runs.", "Give a program only the rights it needs. If something fails: close the door, do not leave it open."],
    ],
    uses: [["Heartbleed (2014)", "A server believed the length a client had written into its message, and sent up to 64 KB of its own memory back, with keys in it."], ["Morris worm (1988)", "The first worm of the Internet used an overflow through gets() in the finger service."]],
    more: [
      { ask: ["Find all problems:", code("void save(char *name, int n) {", "    char path[20];", "    strcpy(path, \"/tmp/\");", "    strcat(path, name);", "    FILE *f = fopen(path, \"w\");", "    int *data = malloc(n * 4);", "    fwrite(data, 4, n, f);", "}")], working: ["1. path overflows if name has more than 14 letters (5 + 14 + the 0 = 20).", "2. name can contain ../ and leave /tmp.", "3. fopen() can fail: f is then NULL.", "4. malloc() can fail; n can be negative, or n * 4 can overflow; sizeof(int) instead of 4.", "5. data was never set: old memory contents get into the file.", "6. No fclose() and no free(): leaks, and perhaps the data never reaches the disk."] },
    ],
  },
];
