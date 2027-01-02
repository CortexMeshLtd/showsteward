Feature: Sharing commands as a pack

  @screen @7/export-pack
  Scenario: I share a command as a pack
    Given I have the command "!brew"
    And I am on the Commands page
    When I choose "Share as a pack" in the menu of "New command"
    Then the page says "Who can use them, their cooldowns and their steps go in. Roles, groups, prices, other triggers (hotkeys and deck buttons too) and Running settings stay here. A command with a check of its own can't go in a pack."
    When I turn on "!brew"
    And I type "Friday games" in "Name"
    And I press "Export…"
    And I save it in the folder "Downloads" as "friday-games.showsteward-pack"
    Then I am told "Saved friday-games.showsteward-pack"
    And I am told "In Downloads. It holds 1 command."

  @core @commands/what-a-pack-leaves-out
  Scenario: A pack leaves out what belongs to my own channel
    Given my viewer points are called "Coins"
    And I have the role "Friend"
    And I have the command "!brew", with:
      | what                                              | is                 |
      | Reply in chat                                     | Brewing            |
      | Cooldown                                          | 30                 |
      | Who can use it                                    | Subs               |
      | Or anyone with                                    | Friend             |
      | Costs points                                      | 50                 |
      | Hotkey                                            | Ctrl + Shift + B   |
      | Trigger                                           | Someone follows    |
      | If it's triggered again while it is still running | Ignore the new one |
      | Group                                             | Raid tools         |
    When I share the command "!brew" as the pack "Friday games"
    Then the file "friday-games.showsteward-pack" has only this about "!brew":
      | what           | is      |
      | Reply in chat  | Brewing |
      | Cooldown       | 30      |
      | Who can use it | Subs    |

  @core @commands/checks-are-not-shared
  Scenario Outline: A command that a pack can't carry whole isn't shared
    Given I have the command "<name>", with:
      | what   | is   |
      | <what> | <is> |
    When I share the command "<name>" as the pack "Friday games"
    Then I am told:
      | words |
      | <why> |
    And no file is made

    Examples:
      | name     | what  | is                        | why                                                                                                   |
      | !pay     | Step  | Take 50 Coins from {user} | !pay has a step that takes points, which a pack can't carry. Untick it, then try again.               |
      | !welcome | Check | First time in your chat   | !welcome has a check of its own under "Only if", which a pack can't carry. Untick it, then try again. |

  @screen @7/import-pack
  Scenario: I see what is in a pack before I add it, and can't add it twice
    Given I have the file "friday-games.showsteward-pack", with:
      | command | replies                | who can use it |
      | !brew   | Brewing one for {user} | Everyone       |
    And I am on the Commands page
    When I choose "Add from a pack" in the menu of "New command"
    And I press "Import a pack file"
    And I choose the file "friday-games.showsteward-pack"
    Then the list "Commands in the pack" has:
      | command | does                                 | who can use it           |
      | !brew   | Say "Brewing one for {user}" in chat | Who can use it: Everyone |
    And ShowSteward isn't asked to do anything
    When I press "Add 1 command"
    Then I am told "Added 1 command: !brew"
    When I choose "Add from a pack" in the menu of "New command"
    And I press "Import a pack file"
    And I choose the file "friday-games.showsteward-pack"
    Then the list "Commands in the pack" has:
      | command | why                                                                |
      | !brew   | You already have !brew, so it is skipped and yours stays as it is. |
    And I can't press "Nothing to add"

  @core @commands/pack-adds-its-commands
  Scenario: Commands from a pack work like mine, and a step that reaches further waits for me
    Given I added the file "friday-games.showsteward-pack", with:
      | command | does                               |
      | !brew   | replies "Brewing one for {user}"   |
      | !ping   | sends a web request to example.com |
    When Kettle_Kat says "!brew" in chat
    Then ShowSteward says "Brewing one for Kettle_Kat" in chat
    When Kettle_Kat says "!ping" in chat
    Then no web request is sent
    And the command "!ping" has a step that needs a look

  @core @7/wrong-file-refused
  Scenario Outline: A file that can't be used changes nothing
    Given I have the file "games.showsteward-pack", with:
      | what       | is     |
      | what it is | <file> |
    When I choose the file "games.showsteward-pack"
    Then I am told "<why>"
    And nothing is saved

    Examples:
      | file                                     | why                                                                                                      |
      | a renamed text file                      | It is not a ShowSteward command pack, or it is damaged.                                                  |
      | an animation                             | It is an animation file, not a command pack. Import it from Animations instead.                          |
      | a pack from a newer ShowSteward          | It was made by a newer version of ShowSteward. Update ShowSteward, then try again.                       |
      | a pack with a step that starts a program | One of its commands names a program or a folder on another computer, which a command pack never carries. |
      | a pack with a hidden price               | One of its commands has a step that takes viewers' points, which a command pack never carries.           |

  @screen @commands/wrong-file-on-the-page
  Scenario: I choose a file that isn't a pack
    Given I have the file "games.showsteward-pack", with:
      | what       | is                  |
      | what it is | a renamed text file |
    And I am on the Commands page
    When I choose "Add from a pack" in the menu of "New command"
    And I press "Import a pack file"
    And I choose the file "games.showsteward-pack"
    Then the page says "This pack can't be added"
    And the page says "It is not a ShowSteward command pack, or it is damaged. Nothing was changed."

  @core @7/pack-with-long-video
  Scenario: I cancel a pack half way, then let it finish
    Given I have the file "party.showsteward-pack", with:
      | what      | is                    |
      | command   | !party                |
      | animation | Party time            |
      | video     | party.mp4, 10 minutes |
    And "party.showsteward-pack" is half way through being added
    When I make the animation "My own"
    And I press "Cancel"
    Then there is no command "!party"
    And there is no animation "Party time"
    And there is no file "party.mp4"
    And the animation "My own" is as I left it
    When I choose the file "party.showsteward-pack"
    And I press "Add 1 command"
    Then the command "!party" has:
      | what      | is         |
      | Animation | Party time |
      | Video     | party.mp4  |

  @core @commands/closed-half-way-through-a-pack
  Scenario: ShowSteward crashes half way through adding a pack
    Given I have the file "party.showsteward-pack", with:
      | what      | is                    |
      | command   | !party                |
      | animation | Party time            |
      | video     | party.mp4, 10 minutes |
    And "party.showsteward-pack" is half way through being added
    When ShowSteward crashes
    And I start ShowSteward
    Then there is no command "!party"
    And there is no animation "Party time"
    And there is no file "party.mp4"

  @screen @commands/pack-says-how-far-it-is
  Scenario: Adding a pack says how far it is, and cancelling says what is happening
    Given I have the file "party.showsteward-pack", with:
      | what    | is        |
      | command | !party    |
      | file    | horn.mp3  |
      | file    | party.mp4 |
    And I am on the Commands page
    When I choose "Add from a pack" in the menu of "New command"
    And I press "Import a pack file"
    And I choose the file "party.showsteward-pack"
    And I press "Add 1 command"
    Then the page says "Adding 1 of 2: horn.mp3"
    When I press "Cancel"
    Then the page says "Cancelling. Taking away anything already added."
    When ShowSteward says it is done
    Then I am told "Cancelled"
    And I am told "Nothing was added."

  @core @commands/ready-made-pack-twice
  Scenario: Adding a ready-made pack twice, and one that needs my link
    Given I added the ready-made pack "Command reactions"
    And I changed the command "!hype" to have:
      | what          | is      |
      | Reply in chat | My hype |
    And I gave no link for my Discord
    When I add the ready-made pack "Command reactions"
    Then no command is there twice
    And the command "!hype" is as I left it
    When I add the ready-made pack "Useful replies"
    Then the command "!discord" is off
