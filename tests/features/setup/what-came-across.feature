Feature: What came across from Firebot, and taking it out again

  @core @setup/role-with-its-people @setup/command-for-a-firebot-role @setup/points-come-across @setup/quotes-keep-their-numbers @setup/firebot-is-never-changed
  Scenario: Roles, points and quotes come across with their people
    Given Firebot is open
    And my viewer points are called "Coins"
    And my note on Rookwood is "Loves castles"
    And Firebot has:
      | what    | name       | is                                                      |
      | role    | Regulars   | Kettle_Kat, Rookwood                                    |
      | command | !regular   | replies "Welcome back, $user", for the role "Regulars"  |
      | points  | Kettle_Kat | 1200                                                    |
      | quote   | 17         | "Not the creeper!", Rookwood, Minecraft, 1 October 2026 |
    When I bring everything across from Firebot
    Then the check says "Who can use it becomes Mods, or anyone with Regulars" for "!regular"
    And the role "Regulars" has:
      | who        |
      | Kettle_Kat |
      | Rookwood   |
    And my note on Rookwood is "Loves castles"
    And Kettle_Kat has 1200 Coins
    And the quote "17" has:
      | what        | is               |
      | The words   | Not the creeper! |
      | Who said it | Rookwood         |
      | Game        | Minecraft        |
      | Date        | 1 Oct 2026       |
    And nothing in Firebot has changed
    When these people chat:
      | who        | says     |
      | NewHere    | !regular |
      | Kettle_Kat | !regular |
    Then ShowSteward answers only Kettle_Kat

  @core @setup/role-without-its-people @setup/same-role-is-used
  Scenario: Roles come from the Setup file alone when Firebot is closed
    Given Firebot isn't open
    And I have the role "Artists"
    And Firebot has:
      | what | name     | is         |
      | role | Regulars | Kettle_Kat |
      | role | artists  | Rookwood   |
    When I bring everything across from Firebot
    Then the check says "Firebot wasn't open, so who is in it there can't come across." for "Regulars"
    And my roles are:
      | name     | people |
      | Artists  | 0      |
      | Regulars | 0      |

  @core @setup/firebot-replies-translated @setup/imported-alerts-play-here @setup/off-in-firebot-off-here @setup/least-amount-comes-too @setup/timers-wait-for-chat
  Scenario: Replies, timed messages and alerts work here as they did in Firebot
    Given Firebot has:
      | what          | name      | is                                        |
      | command       | !lurk     | replies "$user is lurking, enjoy!"        |
      | timed message | Follow me | every 45 minutes, even with nobody around |
      | alert         | Follow    | "$user just followed!"                    |
      | alert         | Raid      | only from 5 viewers                       |
      | alert         | Cheer     | only from 100 bits                        |
      | alert         | Sub       | off                                       |
      | alert         | Gift      | on                                        |
    When I bring everything across from Firebot, with:
      | name       | choice |
      | Gift alert | off    |
    Then the check says "ShowSteward waits for 1 chat line, so it doesn't post to an empty room." for "Follow me"
    And the timed message "Follow me" has:
      | what        | is |
      | Posts every | 45 |
      | Only after  | 1  |
    And my alerts are:
      | alert | is                      |
      | Raid  | on, only from 5 viewers |
      | Cheer | on, only from 100 bits  |
      | Sub   | off                     |
      | Gift  | off                     |
    When Kettle_Kat says "!lurk" in chat
    Then ShowSteward says "Kettle_Kat is lurking, enjoy!" in chat
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays with "Kettle_Kat just followed!"

  @core @9i/commands-and-counter-added @9i/take-out-again @setup/keep-both-of-them @setup/import-takes-a-backup @setup/brought-in-once @setup/bring-in-after-taking-out
  Scenario: Bringing it in once, taking it out, and bringing it in again
    Given I have the command "!hype", with:
      | what          | is   |
      | Reply in chat | mine |
    And I have the counter "Deaths", with:
      | what  | is |
      | Count | 12 |
    And Firebot has:
      | what          | name      | is                   |
      | command       | !hype     | replies "LET'S GOOO" |
      | counter       | Deaths    | 340                  |
      | timed message | Follow me | every 45 minutes     |
    When I bring everything across from Firebot 2 times, with:
      | name   | choice               |
      | !hype  | Keep both, as !hype2 |
      | Deaths | Replace mine         |
    Then what is here is:
      | what          | name      | is  |
      | command       | !hype     |     |
      | command       | !hype2    |     |
      | counter       | Deaths    | 340 |
      | timed message | Follow me |     |
    And ShowSteward took a backup before it came in
    When these people chat:
      | who        | says   |
      | Kettle_Kat | !hype  |
      | Rookwood   | !hype2 |
    Then ShowSteward says "mine" in chat
    And ShowSteward says "LET'S GOOO" in chat
    When I take it all out again
    Then what is here is:
      | what    | name   | is             |
      | command | !hype  | replies "mine" |
      | counter | Deaths | 12             |
    When I bring everything across from Firebot, with:
      | name   | choice               |
      | !hype  | Keep both, as !hype2 |
      | Deaths | Replace mine         |
    Then what is here is:
      | what          | name      | is  |
      | command       | !hype     |     |
      | command       | !hype2    |     |
      | counter       | Deaths    | 340 |
      | timed message | Follow me |     |

  @core @setup/take-out-keeps-my-changes @setup/take-out-roles-too
  Scenario: What I changed since stays as I have it when I take it out
    Given my note on Rookwood is "Loves castles"
    And I have the command "!hug"
    And I have the counter "Wins"
    And Firebot has:
      | what    | name     | is              |
      | command | !hug     | replies "Hugs"  |
      | command | !wave    | replies "Hello" |
      | counter | Wins     | 3               |
      | role    | Regulars | Kettle_Kat      |
      | role    | Artists  | Rookwood        |
    When I bring everything across from Firebot, with:
      | name | choice       |
      | !hug | Replace mine |
      | Wins | Replace mine |
    And I change the command "!hug" to have:
      | what          | is       |
      | Reply in chat | Big hugs |
    And I change the command "!wave" to have:
      | what          | is        |
      | Reply in chat | Big waves |
    And I change the counter "Wins" to have:
      | what  | is |
      | Count | 4  |
    And I make the command "!regular", with:
      | what           | is       |
      | Or anyone with | Regulars |
    And I take it all out again
    Then what is here is:
      | what    | name     | is                  |
      | command | !hug     | replies "Big hugs"  |
      | command | !wave    | replies "Big waves" |
      | command | !regular |                     |
      | counter | Wins     | 4                   |
      | role    | Regulars |                     |
    And my roles are:
      | name     | people |
      | Regulars | 0      |
    And I am told "What you have changed since is left as you have it"
    And my note on Rookwood is "Loves castles"

  @core @9i/other-profile-refused @setup/take-out-in-the-right-profile
  Scenario: It came into my other profile
    Given I have these profiles:
      | name    | in use |
      | Main    | yes    |
      | Charity | no     |
    And Firebot has:
      | what    | name | is             |
      | command | !hug | replies "Hugs" |
    When I bring everything across from Firebot
    And I switch to the profile "Charity"
    And I take it all out again
    Then I am told 'This came into your profile "Main". Switch to that profile first.'
    When I switch to the profile "Main"
    Then I have the command "!hug"
    When I take it all out again
    Then there is no command "!hug"

  @core @setup/take-out-only-the-last
  Scenario: Only the last one is taken out
    Given Firebot has:
      | what          | name      | is                                 |
      | command       | !hug      | replies "Hugs"                     |
      | timed message | Follow me | "Follow me!", every 30 minutes     |
      | counter       | Deaths    | 212                                |
      | quote         | 12        | "I am the storm"                   |
    And I brought everything across from Firebot
    When I bring everything across from Intermission V1
    And I take it all out again
    Then nothing from Intermission V1 is here
    And everything from Firebot is here

  @core @66/firebot-regulars
  Scenario: Somebody who was here only for a role from Firebot goes with it
    Given Firebot has:
      | what    | name     | is                                              |
      | role    | Regulars | Kettle_Kat, NewHere                             |
      | command | !regular | replies "Welcome back", for the role "Regulars" |
    And Kettle_Kat says "hello" in chat
    And NewHere isn't on the Viewers page
    When I bring everything across from Firebot
    Then the role "Regulars" has:
      | who        |
      | Kettle_Kat |
      | NewHere    |
    When I take it all out again
    Then NewHere isn't on the Viewers page
    And Kettle_Kat is on the Viewers page
    And there is no command "!regular"

  @core @setup/all-or-nothing
  Scenario: The disk fills up half way
    Given Firebot has:
      | what    | name | is             |
      | command | !hug | replies "Hugs" |
    When I bring everything across from Firebot
    And my disk is full before all of it is saved
    Then I am told "It couldn't all be saved, so nothing was brought across."
    When my disk has room again
    And 15 seconds pass
    Then everything of mine is as it was
    When I bring everything across from Firebot
    Then I have the command "!hug"

  @core @setup/both-quote-books @setup/quote-added-meanwhile @setup/quotes-go-to-my-channel
  Scenario: Firebot's quotes go after mine, and in the book of the channel I am signed in to
    Given I am signed in to Twitch as "comedymonkey"
    And I have these quotes for "comedymonkey":
      | number | words |
      | 1      | Mine  |
      | 2      | Ours  |
    And I have these quotes for "OtherStreamer":
      | number | words |
      | 1      | Old   |
    And Firebot has:
      | what  | name | is    |
      | quote | 1    | "Yes" |
      | quote | 2    | "No"  |
    When I bring everything across from Firebot, with:
      | name   | choice    |
      | Quotes | Keep both |
    And ModMina says "!quote add Meanwhile" in chat before it is done
    Then my quotes are:
      | number | words     |
      | 1      | Mine      |
      | 2      | Ours      |
      | 3      | Yes       |
      | 4      | No        |
      | 5      | Meanwhile |
    When I sign in to Twitch as "OtherStreamer"
    Then my quotes are:
      | number | words |
      | 1      | Old   |

  @core @setup/role-made-meanwhile
  Scenario: I make the same role while it comes across
    Given Firebot has:
      | what | name     | is         |
      | role | Regulars | Kettle_Kat |
    When I bring everything across from Firebot
    And I make the role "Regulars" before it is done
    Then I am told "A role called Regulars was made in Viewers while this was coming across. Read the settings again, then bring them across."
    And my roles are:
      | name     | people |
      | Regulars | 0      |

  @screen @9i/firebot-alerts-matched @setup/leaving-an-import-asks @9i/leaving-part-way
  Scenario: Firebot's alerts become mine, and I leave with choices made
    Given Firebot has:
      | what  | name           | is                     |
      | alert | Follow         | "$user just followed!" |
      | alert | Raid           | "Raid!"                |
      | alert | Viewer arrived | "Hello"                |
    And I have come to "Your alerts, in ShowSteward" for Firebot
    When I turn off "Raid"
    Then the list has:
      | in Firebot     | here              | words                                                                                                                          |
      | Follow         | Follow            | {user} just followed!                                                                                                          |
      | Incoming raid  | Raid              | Raid!                                                                                                                          |
      | Viewer arrived | No matching alert | ShowSteward has no alert for this. A rule can do it: "Someone chats", with the check "The viewer's first message this stream". |
    When I open the Alerts page
    Then I am asked "Save your changes to the import from Firebot?"
    And the page says "Nothing has been brought across yet."
    When I answer "Keep editing"
    Then "Raid" is off
    When I open the Alerts page
    And I answer "Save"
    Then ShowSteward is asked only once to "Bring it all across"
    And the Alerts page opens

  @screen @setup/leaving-without-choices
  Scenario: I leave without having chosen anything
    Given I have come to "Here is what comes across" for Firebot
    When I go to another page
    Then I am not asked anything
    And ShowSteward isn't asked to do anything

  @screen @9i/bring-across-and-list @setup/list-can-be-saved @setup/last-time @setup/take-out-asks-first @setup/import-backup-is-named
  Scenario: The end says what came and what didn't, and I can come back to it
    Given it is "18 December 2026 19:00"
    And I have come to "Your alerts, in ShowSteward" for Firebot
    When I press "Bring it all across"
    Then the page says:
      | words                                                   |
      | Your Firebot settings are in                            |
      | A backup was taken first: Backups and moving › Backups. |
    And the page lists what came across, and "Left behind" what didn't, each with why
    When I press "Save the list"
    And I save it in the folder "Documents" as "From Firebot.txt"
    Then I am told "Saved From Firebot.txt"
    And the file "From Firebot.txt" has every line of the page, with the reasons
    When I open the Backups and moving page
    Then "Last time" says "From Firebot on 18 December"
    When I open "Restore"
    Then the page says "Taken before an import"
    When I press "Back"
    And I press "See what came across" on "Last time"
    And I press "Take it all out again"
    Then I am asked "Take out what came from Firebot?"
    And ShowSteward isn't asked to do anything

  @screen @setup/list-not-saved
  Scenario: The list can't be saved
    Given I brought everything across from Firebot
    And I am on the Backups and moving page
    And I pressed "See what came across" on "Last time"
    And my disk is full
    When I press "Save the list"
    And I save it in the folder "Documents" as "From Firebot.txt"
    Then I am told "The list was not saved"

  @screen @setup/yes-take-it-out
  Scenario: I say yes to taking it out, and it is gone
    Given Firebot has:
      | what    | name | is             |
      | command | !hug | replies "Hugs" |
    And I brought everything across from Firebot
    And I am on the Backups and moving page
    When I press "See what came across" on "Last time"
    And I press "Take it all out again"
    Then I am asked "Take out what came from Firebot?"
    When I answer "Take it all out"
    Then I am told "Taken out again"
    And the page says "It has been taken out again."
    And there is no command "!hug"
