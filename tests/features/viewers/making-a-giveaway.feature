Feature: Making a giveaway I can run again and again

  @screen @85/page-and-place @85/new-giveaway-defaults @85/prize-saves-it @viewers/giveaway-history-empty
  Scenario: My first giveaway, from an empty page to one I can run
    Given I have no giveaways
    When I open the Giveaways page
    Then the page says "No giveaways yet"
    And I can press:
      | button                   |
      | New giveaway             |
      | Pick someone in chat now |
      | Your giveaways           |
      | History                  |
      | Settings                 |
    When I press "New giveaway" on "No giveaways yet"
    Then the page says "Not saved yet: write the prize"
    And the page has these settings:
      | setting                                         | is                 |
      | Name of this giveaway                           | New giveaway       |
      | A chat command                                  | on                 |
      | Entry command                                   | !join              |
      | A channel point reward                          | off                |
      | Reward title                                    | Enter the giveaway |
      | Reward cost                                     | 1,000              |
      | A word anywhere in a message                    | off                |
      | Entering costs Coins                            | off                |
      | Who                                             | Anyone in chat     |
      | Leave out past winners of this giveaway         | on                 |
      | Tell people in chat when they're in, or why not | off                |
      | Close entries by itself after                   | 5 minutes          |
      | Remind chat every                               | off                |
      | How many                                        | 1                  |
      | How the winners are drawn                       | One at a time      |
      | Must still be in chat at the draw               | on                 |
      | Claim timer                                     | off, 60 seconds    |
    When I type "Elden Ring key (Steam)" in "Prize"
    And I press the key "Tab"
    Then the page says "Saved"
    When I open the Giveaways page
    Then "Elden Ring key (Steam)" says "!join · free · anyone in chat · 1 winner"
    And I can press:
      | button |
      | Run    |
      | Edit   |
    When I choose "History"
    Then the page says "Nothing in History yet"
    And I can't press "Export entrants and winners"
    And I can't press "Clear history…"

  @screen @viewers/giveaway-changes-save
  Scenario: Changes save by themselves, also beside a moderator's
    Given I have the giveaway "Elden Ring key" open
    When I fill in:
      | box                           | words |
      | Entry command                 | !key  |
      | Close entries by itself after | 10    |
      | How many                      | 3     |
    And I go to another page and come back
    Then the page has these settings:
      | setting                       | is         |
      | Entry command                 | !key       |
      | Close entries by itself after | 10 minutes |
      | How many                      | 3          |
    When I type "Friday key" in "Name of this giveaway"
    And the giveaway "Elden Ring key" is changed in another window to have:
      | what  | is    |
      | Prize | A mug |
    Then the page has these settings:
      | setting               | is         |
      | Name of this giveaway | Friday key |
      | Prize                 | A mug      |
    And the page says "Someone changed this giveaway while it was open here"

  @screen @viewers/giveaway-number-not-possible
  Scenario Outline: Something a giveaway can't have
    Given I have the giveaway "Elden Ring key", with:
      | what        | is         |
      | Claim timer | 30 seconds |
    When I open the giveaway "Elden Ring key"
    And I type "<typed>" in "<box>"
    Then I am told "<why>"
    When I press the key "Tab"
    Then I am told "<why>"
    And the giveaway "Elden Ring key" is as I left it

    Examples:
      | box                           | typed | why                            |
      | Prize                         |       | Write the prize.               |
      | How many                      | 0     | Write a number from 1 to 20.   |
      | How many                      | 21    | Write a number from 1 to 20.   |
      | Close entries by itself after | 241   | Write a number from 1 to 240.  |
      | Claim timer                   | 9     | Write a number from 10 to 600. |

  @screen @viewers/giveaway-duplicate @viewers/giveaway-one-way-in
  Scenario: Copying a giveaway, and deleting one
    Given I have the giveaway "Elden Ring key", with:
      | what                   | is         |
      | A channel point reward | on         |
      | Claim timer            | 30 seconds |
    When I open the giveaway "Elden Ring key"
    And I press "Duplicate"
    Then the page has these settings:
      | setting                | is                    |
      | Name of this giveaway  | Elden Ring key (copy) |
      | A channel point reward | off                   |
      | Claim timer            | 30 seconds            |
    And I can't press "A chat command", as "At least one way to enter must be on."
    When I press "Delete"
    Then I am asked "Delete Elden Ring key (copy)?"
    And the question says "This can't be undone."
    When I answer "Delete"
    Then there is no giveaway "Elden Ring key (copy)"
    And there is a giveaway "Elden Ring key"

  @core @viewers/giveaway-delete-running
  Scenario: Deleting the one that is running
    Given the giveaway "Elden Ring key" is open
    When I delete the giveaway "Elden Ring key"
    Then I am told "Elden Ring key is running. End or cancel it on the dashboard first."
    And the giveaway "Elden Ring key" is open

  @core @85/entry-word-taken
  Scenario Outline: An entry word something else uses
    Given I have the <thing>
    And I have the giveaway "Elden Ring key"
    When I change the giveaway "Elden Ring key" to have:
      | what          | is   |
      | Entry command | !hug |
    Then I am told "<why>"
    And the giveaway "Elden Ring key" is as I left it

    Examples:
      | thing          | why                                                                            |
      | command "!hug" | !hug is already used by the command !hug. Choose another word, or rename that. |
      | sound "#hug"   | !hug is the name of a sound. Choose another word.                              |

  @core @viewers/giveaway-words-kept-free
  Scenario Outline: A command can't take a giveaway's words
    Given I have the giveaway "Elden Ring key"
    When I make the command "<word>"
    Then I am told "<word> is already used by giveaways and the Coins raffle."
    And there is no command "<word>"

    Examples:
      | word      |
      | !join     |
      | !giveaway |
      | !raffle   |

  @screen @85/words-in-chat @viewers/giveaway-own-line-stays
  Scenario: What it says in chat, in ready-made words and my own
    Given I have the giveaway "Elden Ring key" open
    When I choose "Short and plain" for "Ready-made lines"
    Then "Opening" says "This is a promotion by {channel}. Twitch does not sponsor or endorse this promotion and is not responsible for it."
    And "Opening" says "Twitch's promotion line is in it"
    When I type "We have a winner!" in "The winner"
    And I choose "Friendly" for "Ready-made lines"
    Then these say:
      | what           | says                                                                                                               |
      | Opening        | This is a promotion by {channel}. Twitch does not sponsor or endorse this promotion and is not responsible for it. |
      | Opening        | Twitch's promotion line is in it                                                                                   |
      | Entries closed | Entries are closed for {prize}. {count} entered. Drawing soon!                                                     |
      | The winner     | We have a winner!                                                                                                  |
    When I fill in:
      | box                    | words                    |
      | Prize                  | Elden Ring key (Steam)   |
      | How the winner gets it | I'll whisper you the key |
    Then these say:
      | what           | says                              |
      | What chat sees | Giveaway: Elden Ring key (Steam)! |
      | What chat sees | We have a winner!                 |
      | What chat sees | I'll whisper you the key          |

  @screen @85/who-can-enter @viewers/giveaway-price-set @viewers/giveaway-run-greyed
  Scenario: Who can enter, what it costs, and how the list shows it
    Given "Viewer points" is on
    And I have the role "Friend"
    And I have these giveaways:
      | name           |
      | Elden Ring key |
      | Sticker pack   |
    When I open the giveaway "Elden Ring key"
    And I choose "Only…" for "Who"
    Then the page says "Who can enter now: nobody yet: choose who."
    And I can press:
      | button |
      | Mods   |
      | VIPs   |
      | Friend |
    When I choose "Followers" for "Who"
    Then I can press "Following for at least"
    And the page says "Who can enter now: followers."
    When I turn on "Entering costs Coins"
    And I type "100" in "Entering costs Coins"
    And I open the Giveaways page
    Then "Elden Ring key" says "!join · 100 Coins · followers · 1 winner"
    When the giveaway "Sticker pack" is running, with:
      | what    | is |
      | Entered | 0  |
    Then the list has:
      | Giveaway       |
      | Sticker pack   |
      | Elden Ring key |
    And "Sticker pack" says "Open now"
    And I can't press "Run" on "Elden Ring key"

  @screen @85/settings-save
  Scenario: What every giveaway shares
    Given I have just installed ShowSteward
    When I open the Giveaways page
    And I choose "Settings"
    Then "Mods can run giveaways from chat" is on
    And "Let viewers from the other channels enter" is off
    And "Who never enters" says "You · Nightbot · StreamElements · Known viewer-list bots"
    When I turn off "Mods can run giveaways from chat"
    And I turn on "Let viewers from the other channels enter"
    And I add "Rookwood" to "Who never enters"
    And I go to another page and come back
    Then "Mods can run giveaways from chat" is off
    And "Let viewers from the other channels enter" is on
    And "Who never enters" says "You · Nightbot · StreamElements · Known viewer-list bots · rookwood"

  @screen @viewers/giveaway-never-enters-refused
  Scenario: A name that can't be added, and one let in again
    Given I have no giveaways
    When I open the Giveaways page
    And I choose "Settings"
    And I add "two words" to "Who never enters"
    Then I am told "Write a Twitch name: letters, digits or _."
    When I add "Nightbot" to "Who never enters"
    Then I am told "nightbot never enters already."
    When I add "Rookwood" to "Who never enters"
    Then "Who never enters" says "rookwood"
    When I press "Let rookwood enter again"
    Then "Who never enters" doesn't say "rookwood"

  @screen @viewers/giveaway-card-added @viewers/giveaway-card-page
  Scenario: Putting the Giveaway card on my overlay
    Given I have the layout "Main" open
    When I open "Add widget"
    Then "Giveaway" comes after "Sounds"
    When I choose "Giveaway"
    Then I am told "Giveaway card added at the top right. It shows only while a giveaway runs."
    When I press "Look closer"
    Then I can press "Play a pretend giveaway"
