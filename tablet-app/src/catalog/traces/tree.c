//# A binary tree: each new number finds its place
#include <stdio.h>
#include <stdlib.h>

typedef struct Node {
    int value;
    struct Node *left, *right;
} Node;

Node *add(Node *p, int value) {
    if (p == NULL) { //@ Is this place still empty?
        p = malloc(sizeof(Node)); //@ Yes: a new node belongs here.
        p->value = value;
        p->left = p->right = NULL;
    } else if (value < p->value) {
        p->left = add(p->left, value); //@ Smaller: the same question for the left side.
    } else {
        p->right = add(p->right, value); //@ Not smaller: the same question for the right side.
    }
    return p; //@ The caller stores this address: here a new node is hung into the tree.
}

int main(void) {
    Node *root = NULL; //@ An empty tree.
    root = add(root, 5);
    root = add(root, 2);
    root = add(root, 8);
    root = add(root, 3);
    printf("%d\n", root->left->right->value);
    return 0;
}
