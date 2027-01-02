//# Remove from a linked list with a Node **
#include <stdio.h>
#include <stdlib.h>

typedef struct Node {
    int value;
    struct Node *next;
} Node;

int main(void) {
    Node *head = NULL;
    for (int i = 3; i >= 1; i--) {
        Node *n = malloc(sizeof *n);
        n->value = i;
        n->next = head;
        head = n;
    }
    Node **at = &head; //@ The address of the pointer that leads to the first node.
    while ((*at)->value != 2) { //@ Is it the node behind this pointer?
        at = &(*at)->next; //@ No: go on to the next pointer, the one inside the node.
    }
    Node *old = *at; //@ The node that is to go.
    *at = old->next; //@ The pointer before it jumps over it. The same line also works for the first node.
    free(old);
    printf("%d %d\n", head->value, head->next->value);
    free(head->next);
    free(head);
    return 0;
}
