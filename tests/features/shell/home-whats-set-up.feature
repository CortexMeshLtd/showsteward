Feature: Home lists what is set up

  @screen @9u/whats-set-up
  Scenario: What's set up is one line that opens
    Given I have set up:
      | what               | has                                                            |
      | Twitch             | signed in as comedymonkey, a Twitch Affiliate                  |
      | OBS                | version 33.0.3, with the overlay in every scene that had it    |
      | Alerts             | 24 alerts, 14 of them on                                       |
      | Commands           | 14 commands and 3 timed messages                               |
      | Sounds             | 12 sounds                                                      |
      | Channel rewards    | 12 rewards, 5 of them made in ShowSteward                      |
      | Music              | 1284 tracks in 2 folders and Plex                              |
      | Donations          | Ko-fi and Tiltify                                              |
      | Read aloud         | the voice Stuart Bell, used by !tts and my Cheer alert         |
      | Chat filters       | Family friendly on, and the filter for links                   |
      | Discord            | connected as ShowSteward, posting when I go live and my recaps |
      | Philips Hue lights | a bridge called Upstairs, with 3 rooms and 11 lights           |
      | Home Assistant     | one called Home, with 3 lights and 2 scripts                   |
      | Decks              | a Stream Deck connected, and one phone and one tablet paired   |
    When I open the Home page
    Then "What's set up" says "14 things set up, all working"
    And "What's set up" is folded
    And the page says "Everything is ready for your next stream."
    And the page says "Nothing needs a look."
    When I open "What's set up"
    Then the list "What's set up" has:
      | what               | says                                           | state     | dot   |
      | Twitch             | Signed in as comedymonkey · Affiliate          | Working   | green |
      | OBS                | Connected to OBS 33.0.3                        | Working   | green |
      | Alerts             | 14 of 24 switched on                           | Working   | green |
      | Commands           | 14 commands · 3 timers                         | Working   | green |
      | Sounds             | 12 sounds                                      | Working   | green |
      | Channel rewards    | 12 of 50 used · 5 made in ShowSteward          | Working   | green |
      | Music              | 1,284 tracks from 2 folders and Plex           | Working   | green |
      | Donations          | Ko-fi, Tiltify and Twitch charity connected    | Working   | green |
      | Read aloud         | Stuart Bell · used by the Cheer alert and !tts | Working   | green |
      | Chat filters       | Family friendly on · links filtered            | Working   | green |
      | Discord            | Going live and recaps posted as "ShowSteward"  | Connected | green |
      | Philips Hue lights | “Upstairs” · 3 rooms, 11 lights                | Connected | green |
      | Home Assistant     | “Home” · 3 lights, 2 scripts                   | Connected | green |
      | Decks              | Stream Deck, one phone and one tablet paired   | Working   | green |

  @screen @shell/set-up-opens-its-page
  Scenario: Each of them opens its page
    Given I have set up:
      | what            | has                                                         |
      | Twitch          | signed in as comedymonkey, a Twitch Affiliate               |
      | OBS             | version 33.0.3, with the overlay in every scene that had it |
      | Alerts          | 24 alerts, 14 of them on                                    |
      | Commands        | 14 commands and 3 timed messages                            |
      | Sounds          | 12 sounds                                                   |
      | Channel rewards | 12 rewards, 5 of them made in ShowSteward                   |
      | Music           | 1284 tracks in 2 folders and Plex                           |
    When I open the Home page
    And I open "What's set up"
    Then the list "What's set up" has these among others:
      | what            | opens                               |
      | Twitch          | the Twitch page                     |
      | OBS             | the OBS page                        |
      | Alerts          | the Alerts page                     |
      | Commands        | the Commands page                   |
      | Sounds          | the Sounds page                     |
      | Channel rewards | the Channel rewards page            |
      | Music           | my music folders, on the Music page |

  @screen @shell/connected-opens-its-page
  Scenario: And so does each thing I connected
    Given I have set up:
      | what               | has                                                            |
      | Twitch             | signed in as comedymonkey, a Twitch Affiliate                  |
      | OBS                | version 33.0.3, with the overlay in every scene that had it    |
      | Donations          | Ko-fi and Tiltify                                              |
      | Read aloud         | the voice Stuart Bell, used by !tts and my Cheer alert         |
      | Chat filters       | Family friendly on, and the filter for links                   |
      | Discord            | connected as ShowSteward, posting when I go live and my recaps |
      | Philips Hue lights | a bridge called Upstairs, with 3 rooms and 11 lights           |
      | Home Assistant     | one called Home, with 3 lights and 2 scripts                   |
      | Decks              | a Stream Deck connected, and one phone and one tablet paired   |
    When I open the Home page
    And I open "What's set up"
    Then the list "What's set up" has these among others:
      | what               | opens                   |
      | Donations          | the Integrations page   |
      | Read aloud         | the Read aloud page     |
      | Chat filters       | the Chat filters page   |
      | Discord            | the Discord page        |
      | Philips Hue lights | the Philips Hue page    |
      | Home Assistant     | the Home Assistant page |
      | Decks              | the Decks page          |

  @screen @shell/not-ready-before-set-up @shell/not-set-up-yet-is-blue @shell/set-up-starts-open
  Scenario Outline: Home sees me through to my first stream
    Given nothing has been set up
    When I open the Home page
    Then the page says "Sign in to Twitch and connect OBS to get ready for your first stream."
    And the list "Needs attention" has:
      | what                    | button  | opens           | colour |
      | Twitch isn't set up yet | Show me | the Twitch page | blue   |
      | OBS isn't set up yet    | Show me | the OBS page    | blue   |
    And "What's set up" says "Nothing set up yet"
    And the list "What's set up" has:
      | what   |
      | Twitch |
      | OBS    |
    And these buttons open:
      | button            | opens           |
      | Sign in to Twitch | the Twitch page |
      | connect OBS       | the OBS page    |
    When <first>
    Then the page says "<words>"
    And these buttons open:
      | button | opens              |
      | <link> | the <missing> page |
    And "What's set up" says "<set up>"
    And "What's set up" is open
    When <second>
    Then the page says "Everything is ready for your next stream."
    And "What's set up" is folded

    Examples:
      | first                            | set up                       | missing | words                                                 | link              | second                           |
      | I connect OBS and add my overlay | 3 things set up, all working | Twitch  | Sign in to Twitch to get ready for your first stream. | Sign in to Twitch | I connect Twitch                 |
      | I connect Twitch                 | 4 things set up, all working | OBS     | Connect OBS to get ready for your first stream.       | Connect OBS       | I connect OBS and add my overlay |

  @screen @shell/closed-obs-quiet-in-set-up
  Scenario: A closed OBS is nothing to worry about while I am not live
    Given I have set up:
      | what   | has                       |
      | Twitch | signed in as comedymonkey |
      | OBS    | version 33.0.3            |
    And OBS is closed
    And I am not live
    When I open the Home page
    Then the page says "Everything is ready for your next stream."
    And "What's set up" is open
    And "OBS" has a grey dot
    And "What's set up" says "5 things set up, OBS is closed"

  @screen @shell/wrong-shows-while-folded
  Scenario: What is wrong shows without opening the list
    Given I have set up:
      | what      | has                                    |
      | Twitch    | signed in as comedymonkey              |
      | OBS       | version 33.0.3                         |
      | Alerts    | 24 alerts, 14 of them on               |
      | Donations | Tiltify, which I must sign in to again |
    When I open the Home page
    Then "What's set up" says "5 things set up, one needs a look"
    And "What's set up" is folded
    And the list "What's set up" has:
      | what      | state        |
      | Donations | Needs a look |

  @screen @shell/sounds-are-set-up-too
  Scenario: My sounds are in the list
    Given I have set up:
      | what   | has       |
      | Sounds | 12 sounds |
    When I open the Home page
    And I open "What's set up"
    Then "Sounds" says "12 sounds"
    And these buttons open:
      | button | on     | opens           |
      | Open   | Sounds | the Sounds page |
