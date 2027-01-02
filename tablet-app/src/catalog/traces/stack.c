//# A stack: last in, first out
#include <stdio.h>

typedef struct {
    int items[4];
    int count;
} Stack;

void push(Stack *s, int value) {
    s->items[s->count] = value; //@ count is also the index of the first free place.
    s->count++;
}

int pop(Stack *s) {
    s->count--; //@ First one back,
    return s->items[s->count]; //@ then take it. The old number stays there, but it no longer counts.
}

int main(void) {
    Stack s = {{0}, 0};
    push(&s, 3);
    push(&s, 4);
    int b = pop(&s);
    int a = pop(&s);
    push(&s, a + b); //@ This is how a calculator works that reads 3 4 +.
    printf("%d\n", s.items[0]);
    return 0;
}
