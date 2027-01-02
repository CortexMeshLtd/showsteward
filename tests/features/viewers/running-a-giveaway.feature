Feature: Running a giveaway in chat

  @core @85/panel-nothing-running @85/join-from-real-chat
  Scenario: A giveaway, from opening it to its winner
    Given I signed in to Twitch as "MyChannel"
    And I am live
    And I have the giveaway "Elden Ring key", with:
      | what                   | is                       |
      | Prize                  | Elden Ring key (Steam)   |
      | How the winner gets it | I'll whisper you the key |
    And chance picks "Kettle_Kat" for "the draw"
    When I run the giveaway "Elden Ring key"
    Then ShowSteward says "Giveaway: Elden Ring key (Steam)! Type !join to enter. Closes in 5 minutes. This is a promotion by MyChannel. Twitch does not sponsor or endorse this promotion and is not responsible for it." in chat
    And the giveaway "Elden Ring key" has:
      | what      | is             |
      | Entries   | open           |
      | Who       | Anyone in chat |
      | Entered   | 0              |
      | Time left | 5 minutes      |
    When these people chat:
      | who        | says  |
      | Rookwood   | !join |
      | Kettle_Kat | !join |
    Then these people are in the giveaway:
      | who        |
      | Kettle_Kat |
      | Rookwood   |
    When I press "Close entries"
    Then I am told "Entries closed for Elden Ring key: 2 entered."
    And ShowSteward says "Entries are closed for Elden Ring key (Steam). 2 entered. Drawing soon!" in chat
    When I press "Draw a winner"
    And the draw lands on Kettle_Kat
    Then ShowSteward says "Kettle_Kat wins Elden Ring key (Steam)!" in chat
    When I press "Accept the winner"
    Then ShowSteward says "Congratulations Kettle_Kat! I'll whisper you the key" in chat
    And Activity says "Kettle_Kat won Elden Ring key (Steam) · accepted by you"

  @core @85/closes-and-opens-again @85/more-time-and-reminder
  Scenario: A reminder, more time, and entries that close by themselves
    Given I have the giveaway "Elden Ring key"
    And I ran the giveaway "Elden Ring key"
    When 3 people say "!join" in chat
    And 1 minute passes
    And I press "Send a reminder now"
    Then ShowSteward says "3 have entered for Elden Ring key. Type !join to join them: 4 minutes left." in chat
    When 2 minutes pass
    And I press "Add 5 minutes"
    Then the giveaway "Elden Ring key" has:
      | what      | is        |
      | Time left | 7 minutes |
    When 419 seconds pass
    Then the giveaway "Elden Ring key" is open
    When 1 second passes
    Then the giveaway "Elden Ring key" is closed
    And ShowSteward says "Entries are closed for Elden Ring key. 3 entered. Drawing soon!" in chat
    When I press "Open again"
    Then the giveaway "Elden Ring key" has:
      | what      | is        |
      | Entries   | open      |
      | Entered   | 3         |
      | Time left | 5 minutes |

  @core @viewers/giveaway-time
  Scenario Outline: When entries close, and how often chat is reminded
    Given I have the giveaway "Elden Ring key", with:
      | what                          | is       |
      | Close entries by itself after | <closes> |
      | Remind chat every             | <every>  |
    When I run the giveaway "Elden Ring key"
    And <time> pass
    Then the giveaway "Elden Ring key" is <state>
    And chat is reminded <reminders> times

    Examples:
      | closes    | every     | time        | state  | reminders |
      | 1 minute  | off       | 59 seconds  | open   | 0         |
      | 1 minute  | off       | 60 seconds  | closed | 0         |
      | 5 minutes | off       | 299 seconds | open   | 0         |
      | 5 minutes | 2 minutes | 119 seconds | open   | 0         |
      | 5 minutes | 2 minutes | 2 minutes   | open   | 1         |
      | 5 minutes | 2 minutes | 4 minutes   | open   | 2         |
      | 5 minutes | 2 minutes | 60 minutes  | closed | 2         |
      | off       | off       | 60 minutes  | open   | 0         |

  @core @viewers/giveaway-announcement
  Scenario: With no closing time, as an announcement and a pinned message
    Given I signed in to Twitch as "MyChannel"
    And I have the giveaway "Elden Ring key", with:
      | what                                                 | is     |
      | Close entries by itself after                        | off    |
      | Send the opening and winner lines as an announcement | Purple |
      | Pin a message while it's open                        | on     |
    When I run the giveaway "Elden Ring key"
    Then Twitch is sent:
      | what           | is                                                                                                                                                                |
      | Announcement   | Giveaway: Elden Ring key! Type !join to enter. This is a promotion by MyChannel. Twitch does not sponsor or endorse this promotion and is not responsible for it. |
      | Colour         | Purple                                                                                                                                                            |
      | Message        | Giveaway open: type !join                                                                                                                                         |
      | Pinned message | Giveaway open: type !join                                                                                                                                         |
    When I press "Close entries"
    Then Twitch is sent:
      | what           | is                                                              |
      | Pinned message | none                                                            |
      | Message        | Entries are closed for Elden Ring key. 0 entered. Drawing soon! |

  @core @viewers/giveaway-line-changed-while-open
  Scenario Outline: My own Entries closed line, written while entries are open
    Given I have the giveaway "Elden Ring key"
    And I ran the giveaway "Elden Ring key"
    When I change the giveaway "Elden Ring key" to have:
      | what           | is     |
      | Entries closed | <line> |
    And I press "Close entries"
    Then the giveaway "Elden Ring key" is closed
    And <said>

    Examples:
      | line      | said                                 |
      | Too late! | ShowSteward says "Too late!" in chat |
      |           | nothing is said in chat              |

  @core @viewers/giveaway-cant-run
  Scenario Outline: When a giveaway can't run
    Given I have the giveaway "Elden Ring key", with:
      | what                 | is     |
      | Entering costs Coins | <cost> |
      | Who                  | <who>  |
    And <state>
    When I run the giveaway "Elden Ring key"
    Then I am told "<why>"
    And nothing is said in chat

    Examples:
      | cost | who                       | state                               | why                                                                                         |
      | off  | Anyone in chat            | I am not signed in to Twitch        | Connect Twitch first: there is no channel signed in.                                        |
      | off  | Anyone in chat            | the giveaway "Sticker pack" is open | Sticker pack is open. One giveaway runs at a time: end or cancel it on the dashboard first. |
      | 100  | Anyone in chat            | "Viewer points" is off              | Entering costs Coins, but viewer points are off. Switch them on, or make it free.           |
      | off  | Only…, with nobody chosen | I am signed in to Twitch            | Choose who can enter under Only…, or pick another Who.                                      |

  @screen @viewers/giveaway-panel
  Scenario: The Giveaway panel, from nothing running to the winner
    Given I have the giveaway "Elden Ring key"
    And the Giveaway panel is on my dashboard
    And chance picks "Kettle_Kat" for "the draw"
    When I open the dashboard
    Then "Giveaway to run" is set to "Elden Ring key"
    And I can press:
      | button                   |
      | Run                      |
      | Pick someone in chat now |
      | New giveaway             |
    When the giveaway "Elden Ring key" is running, with:
      | what      | is        |
      | Entered   | 0         |
      | Time left | 5 minutes |
    Then the Giveaway panel says:
      | words          |
      | Open           |
      | 5:00           |
      | 0 entered      |
      | !join          |
      | Anyone in chat |
    When the giveaway "Elden Ring key" is running, with:
      | what    | is     |
      | Entries | closed |
      | Entered | 12     |
    And I press "Draw a winner"
    Then the Giveaway panel says:
      | words                                                      |
      | Drawing…                                                   |
      | Showing on stream now. You see the winner when viewers do. |
    When the draw lands on Kettle_Kat
    Then the Giveaway panel says:
      | words               |
      | Kettle_Kat          |
      | 1 of 12 in the draw |

  @screen @viewers/giveaway-find-entrant
  Scenario: Finding who entered
    Given the Giveaway panel is on my dashboard
    And the giveaway "Elden Ring key" is running, with:
      | what                          | is         |
      | Close entries by itself after | off        |
      | Entered                       | 60         |
      | First in                      | Kettle_Kat |
    When I type "kettle" in "Find someone who entered"
    Then the Giveaway panel says "Kettle_Kat · !join"
    When I type "rook" in "Find someone who entered"
    Then the Giveaway panel says 'Nobody who entered matches "rook".'
    When I open "More"
    Then I can press "Send a reminder now"
    And the page has no "Add 5 minutes"

  @screen @viewers/giveaway-panel-won
  Scenario: The panel once somebody has won
    Given the Giveaway panel is on my dashboard
    And the giveaway "Elden Ring key" is running, with:
      | what   | is         |
      | Winner | Kettle_Kat |
    When I press "Accept"
    Then the Giveaway panel says "Kettle_Kat won"
    And I can press "Run another"

  @screen @viewers/giveaway-panel-larger-text
  Scenario: The panel with larger text
    Given my settings are:
      | setting   | is   |
      | Text size | 125% |
    And the Giveaway panel is on my dashboard
    When the giveaway "Elden Ring key" is running, with:
      | what    | is |
      | Entered | 3  |
    Then nothing is cut off in the Giveaway panel

  @screen @viewers/giveaway-panel-narrow
  Scenario: A panel too narrow for everything
    Given the Giveaway panel is on my dashboard
    And the giveaway "Elden Ring key" is running, with:
      | what    | is     |
      | Entries | closed |
      | Entered | 3      |
    When I make the Giveaway panel 290 pixels wide
    Then the Giveaway panel says "Closed · 3"
    And I can press "Draw"
    And the page doesn't say "Names on the wheel"
    When I press "Open the giveaway panel"
    Then the page says "Names on the wheel"
