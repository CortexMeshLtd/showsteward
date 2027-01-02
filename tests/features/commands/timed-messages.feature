Feature: Timed messages

  @screen @8/new-timer-defaults @8/add-timer
  Scenario: I add a timer, starting from sensible settings
    Given I have no timed messages
    When I open the Automation page
    Then the page says "No timers yet"
    When I press "New timer" on "No timers yet"
    Then my settings are:
      | setting                                                   | is            |
      | Posts every                                               | 20 min        |
      | Only after                                                | 15 chat lines |
      | Only while I'm live                                       | on            |
      | Also post when the stream starts, whatever the chat lines | on            |
    When I fill in:
      | box         | words     |
      | Timer       | Socials   |
      | Message     | Follow me |
      | Posts every | 5         |
    And I press "Add timer"
    Then I am told "Added Socials"
    And the list "Timers" has:
      | Timer   | Message   |
      | Socials | Follow me |
    And the timed message "Socials" has:
      | what         | is |
      | Posts every  | 5  |
      | Only after   | 15 |

  @screen @commands/new-timer-with-a-full-disk
  Scenario: A new timer my disk had no room for is there once, however often I add it
    Given I have no timed messages
    And I am on the Automation page
    When I press "New timer" on "No timers yet"
    And I fill in:
      | box     | words     |
      | Timer   | Socials   |
      | Message | Follow me |
    And my disk is full
    And I press "Add timer"
    Then the page says "Not saved: your disk is full"
    When my disk has room again
    And I press "Add timer"
    Then I am told "Added Socials"
    And I have only the timed message "Socials"

  @screen @8/timers-fold-and-search
  Scenario: Timers I folded away stay folded until I open them
    Given I have these timed messages:
      | name    | switched | next      |
      | Socials | on       | 4 minutes |
      | Tips    | off      |           |
    And I am on the Automation page
    When I press "Hide" on "Timers"
    And I go to another page and come back
    Then "Timers" says "2 timed messages · 1 on · next: Socials in"
    And "Tips" isn't in the list
    When I press "Show" on "Timers"
    Then "Socials" is in the list
    And "Tips" is in the list

  @screen @commands/many-timers-start-folded
  Scenario Outline: A long list of timers starts folded
    Given I have <number> timed messages
    When I open the Automation page
    Then I can press "<button>" on "Timers"

    Examples:
      | number | button |
      | 4      | Hide   |
      | 5      | Show   |

  @screen @commands/posted-says-so
  Scenario: The menu of a timer
    Given I have the timed message "Socials"
    And I am on the Automation page
    When I choose "Post now" in the menu of "Socials"
    Then I am told "Posted Socials"
    When I disconnect Twitch
    And I choose "Post now" in the menu of "Socials"
    Then I am told "Socials was not posted"
    And I am told "Connect your Twitch account to send chat messages."
    When I choose "Delete" in the menu of "Socials"
    Then I am asked "Delete Socials?"
    When I answer "Keep it"
    And I choose "Edit" in the menu of "Socials"
    And I turn off "Only while I'm live"
    And I press "Save"
    Then I am told "Saved Socials"
    And the timed message "Socials" has:
      | what                | is  |
      | Only while I'm live | off |

  @core @8/posts-after-active-chat
  Scenario: A timed message waits for the minutes and for viewers to chat
    Given I am live
    And I have the timed message "Socials", with:
      | what                                                      | is        |
      | Message                                                   | Follow me |
      | Posts every                                               | 5         |
      | Only after                                                | 15        |
      | Also post when the stream starts, whatever the chat lines | off       |
    When 30 people say "hi" in chat
    And 4 minutes pass
    Then nothing is said in chat
    When 1 minute passes
    Then ShowSteward says "Follow me" in chat
    When 14 people say "hi" in chat
    And ShowSteward sends 10 messages of its own
    And 5 minutes pass
    Then ShowSteward doesn't say "Follow me" in chat
    When Kettle_Kat says "hi" in chat
    And 1 minute passes
    Then ShowSteward says "Follow me" in chat

  @core @8/offline-timer-waits
  Scenario: Nothing is posted while I am not live, but for what I allowed
    Given I am not live
    And I have these timed messages:
      | name    | message   | Posts every | Only after | Only while I'm live | switched |
      | Socials | Follow me | 5           | 15         | on                  | on       |
      | Tips    | Drink up  | 5           | 15         | off                 | on       |
      | Old     | Old news  | 5           | 15         | off                 | off      |
    When 15 people say "hi" in chat
    And 5 minutes pass
    Then ShowSteward says "Drink up" in chat
    And ShowSteward doesn't say "Follow me" in chat
    And ShowSteward doesn't say "Old news" in chat

  @core @commands/live-message-once-i-am-live
  Scenario Outline: When a message for my stream first posts
    Given I have the timed message "Socials", with:
      | what                                                      | is         |
      | Message                                                   | Follow me  |
      | Posts every                                               | 5          |
      | Only after                                                | 15         |
      | Only while I'm live                                       | on         |
      | Also post when the stream starts, whatever the chat lines | <at start> |
    When my stream starts
    Then ShowSteward has said "Follow me" in chat <now> times
    When 15 people say "hi" in chat
    And 5 minutes pass
    Then ShowSteward has said "Follow me" in chat <later> times

    Examples:
      | at start | now | later |
      | on       | 1   | 2     |
      | off      | 0   | 1     |

  @core @commands/posts-as-the-stream-starts
  Scenario: A message posts as my stream starts, not when I join it late or it comes back
    Given I have the timed message "Welcome", with:
      | what                                                      | is      |
      | Message                                                   | Welcome |
      | Also post when the stream starts, whatever the chat lines | on      |
    And I closed ShowSteward
    When my stream starts
    And 1 hour passes
    And I start ShowSteward
    Then nothing is said in chat
    When my stream ends
    And 1 hour passes
    And my stream starts
    Then ShowSteward has said "Welcome" in chat 1 time
    When my stream drops
    And my stream comes back within 10 minutes
    Then ShowSteward has said "Welcome" in chat 1 time

  @core @8/post-now @commands/messages-take-turns
  Scenario: Several messages take turns, and I post one now
    Given I am not live
    And I have the timed message "Tips", with:
      | what                | is       |
      | Message             | One, Two |
      | Posts every         | 5        |
      | Only after          | 1        |
      | Only while I'm live | off      |
    When 4 minutes pass
    And I post the timed message "Tips" now
    Then ShowSteward says "One" in chat
    When Kettle_Kat says "hi" in chat
    And 4 minutes pass
    Then nothing is said in chat
    When 1 minute passes
    Then ShowSteward says "Two" in chat
    When I change the timed message "Tips" to have:
      | what    | is            |
      | Message | Free tea, Two |
    And Kettle_Kat says "hi" in chat
    And 5 minutes pass
    Then ShowSteward says "Free tea" in chat

  @core @commands/timer-cannot-run-twitch-commands
  Scenario: A message that Twitch would run as a chat command is refused
    When I make the timed message "Oops", with:
      | what    | is     |
      | Message | /clear |
    Then I am told "The message cannot start with / or . because Twitch would treat it as a chat command."
    And there is no timed message "Oops"
