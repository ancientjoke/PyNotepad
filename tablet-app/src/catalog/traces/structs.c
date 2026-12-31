//# A struct by value and by address
#include <stdio.h>

typedef struct {
    int points;
    int level;
} Player;

void bonus_wrong(Player p) {
    p.points += 10; //@ This is the copy. The original does not notice.
} //@ The copy disappears together with the frame.

void bonus(Player *p) {
    p->points += 10; //@ Follow the arrow: this is the original.
}

int main(void) {
    Player ada = {50, 1};
    Player twin = ada; //@ All members are copied.
    bonus_wrong(ada); //@ The whole struct is copied into the parameter.
    bonus(&ada); //@ Only the address is copied.
    printf("%d %d\n", ada.points, twin.points);
    return 0;
}
