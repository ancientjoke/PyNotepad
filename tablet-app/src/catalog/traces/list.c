//# A linked list: put in front, then release
#include <stdio.h>
#include <stdlib.h>

typedef struct Node {
    int value;
    struct Node *next;
} Node;

Node *push(Node *first, int value) {
    Node *node = malloc(sizeof(Node)); //@ Room for one element, still with rubbish in it.
    node->value = value;
    node->next = first; //@ The new one points to what was the beginning until now.
    return node; //@ It becomes the new beginning.
}

int main(void) {
    Node *list = NULL; //@ An empty list.
    for (int i = 1; i <= 3; i++) {
        list = push(list, i * 10);
    }
    while (list != NULL) {
        Node *next = list->next; //@ Save the way to the next one before free.
        printf("%d\n", list->value);
        free(list);
        list = next;
    }
    return 0;
}
