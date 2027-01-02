Feature: What ShowSteward posts in my Discord channel

  Rule: You went live

    @core @61/back-soon-not-posted-twice
    Scenario: The post goes a minute after I go live, and once for the same stream
      Given Discord is connected
      And "You went live" is on
      And my title is "Nether tonight!"
      And my category is "Minecraft"
      When my stream starts
      And 1 minute passes
      Then Discord is sent:
        | what     | is                       |
        | Title    | Nether tonight!          |
        | Category | Minecraft                |
        | Link     | my channel on Twitch     |
        | Picture  | my stream                |
      When ShowSteward restarts
      And 2 minutes pass
      Then Discord has 1 post from me
      When my stream drops for 9 minutes
      And 1 minute passes
      Then Discord has 1 post from me
      When my stream drops for 11 minutes
      And 1 minute passes
      Then Discord has 2 posts from me

    @core @show/who-a-live-post-pings
    Scenario Outline: Only the people I chose are pinged
      Given Discord is connected
      And "You went live" is on
      And "Who gets pinged" is set to "<choice>"
      And "What to post" is set to "Live now: {title}"
      And my title is "Building with @everyone"
      When my stream starts
      And 1 minute passes
      Then Discord is sent:
        | what  | is    |
        | Pings | <who> |

      Examples:
        | choice                  | who                       |
        | Nobody                  | nobody                    |
        | Everyone (@everyone)    | everyone                  |
        | Everyone online (@here) | everyone online           |
        | the role Fans           | people with the role Fans |

    @core @show/stream-over-before-its-post
    Scenario: A stream that ends within its first minute isn't posted
      Given Discord is connected
      And "You went live" is on
      When my stream starts
      And 30 seconds pass
      And my stream ends
      And 11 minutes pass
      Then nothing is sent to Discord
      And Activity has:
        | line                                                                                |
        | “You went live” wasn't posted to Discord: the stream had ended before it could go. |

    @by-hand @to-build @61/real-going-live-post
    Scenario: A real stream, clip and schedule in my real Discord channel
      Given I made a webhook in Discord by the three steps on the page
      When I paste its address and press "Connect and send a test"
      Then the test is in my channel in Discord, and nobody was pinged
      When I switch every post on, choose a role of mine to ping, and go live on Twitch
      Then about a minute later the post is in Discord with my title, category, link and picture
      And people with the role were pinged
      When I make a clip, and add and cancel a stream on my real schedule
      Then the clip plays in Discord
      And the days and times are right for a reader in another country

  Rule: Clips, my schedule and the recap

    Background:
      Given Discord is connected

    @core @61/clip-and-schedule-posts
    Scenario Outline: Only the clips I make myself are posted
      Given "A new clip" is on
      And I am live
      When a clip is made by "<what>"
      Then Discord has <posts> posts from me

      Examples:
        | what                      | posts |
        | my deck button            | 1     |
        | my hotkey                 | 1     |
        | my own !clip in chat      | 1     |
        | a viewer's !clip in chat  | 0     |
        | a rule, when I get a raid | 0     |

    @core @show/schedule-changes-posted
    Scenario: A change to my schedule is posted as what it is, but not a new title alone
      Given "A change to your schedule" is on
      And my schedule on Twitch is:
        | title        | day    | starts | how often  |
        | Weekly build | Friday | 19:00  | every week |
      When I add to my schedule:
        | title    | day     | starts | how often  |
        | Redstone | Tuesday | 18:00  | every week |
      Then Discord is sent:
        | what  | is                              |
        | Words | New on the schedule             |
        | Title | Redstone                        |
        | When  | every week                      |
        | Time  | shown in each reader's own time |
      When I change "Weekly build" on my schedule to have:
        | what | is       |
        | Day  | Saturday |
      Then Discord is sent:
        | what  | is                              |
        | Words | Moved                           |
        | Title | Weekly build                    |
        | When  | every week from Saturday        |
        | Time  | shown in each reader's own time |
      When I change "Weekly build" on my schedule to have:
        | what  | is         |
        | Title | Boss night |
      Then "Boss night" is on my schedule on "Saturday 19:00"
      And Discord has 2 posts from me
      When I cancel the next "Boss night"
      Then Discord is sent:
        | what  | is                              |
        | Words | Cancelled                       |
        | Title | Boss night                      |
        | When  | only that day                   |
        | Time  | shown in each reader's own time |
      When I delete "Boss night" from my schedule
      Then Discord is sent:
        | what  | is               |
        | Words | Off the schedule |
        | Title | Boss night       |
        | When  | every week       |

    @core @61/recap-post
    Scenario: The recap thanks people, never says how much they gave, and names can't ping or link
      Given "The recap" is on
      And my stream so far has:
        | what          | is                                                      |
        | Length        | 1 hour 5 minutes                                        |
        | Category      | Minecraft                                               |
        | New followers | 3                                                       |
        | Subs          | SubSam                                                  |
        | Donations     | £5.00 from Rookwood, @everyone and www.example.com each |
      When my stream ends
      And the recap of my real stream is ready
      Then Discord is sent:
        | what          | is                                           |
        | Length        | 1 hour 5 minutes                             |
        | Category      | Minecraft                                    |
        | New followers | 3                                            |
        | Thanks        | Rookwood, @everyone, www.example.com         |
        | Pings         | nobody                                       |
        | Links         | none to www.example.com                      |
        | Money         | not said                                     |

  Rule: When a post can't go

    Background:
      Given Discord is connected

    @core @61/discord-not-answering
    Scenario: A post waits up to 10 minutes for Discord
      Given "A new clip" is on
      And I am live
      When Discord can't be reached
      And a clip is made by "my deck button"
      And 9 minutes pass
      And ShowSteward restarts
      And Discord answers again
      And 1 minute passes
      Then Discord is sent:
        | what | is             |
        | Link | the clip       |

    @core @show/discord-post-lost
    Scenario: I am told of a lost post until the next gets through
      Given "A new clip" is on
      And I am live
      When Discord can't be reached
      And a clip is made by "my deck button"
      And 12 minutes pass
      And Discord answers again
      Then Discord has 0 posts from me
      And Activity says "Discord didn't take “A new clip” for 10 minutes, so it wasn't posted. Discord didn't answer."
      And "Discord" says "“A new clip” didn't reach Discord"
      When a clip is made by "my deck button"
      Then Discord has 1 post from me
      And "Discord" doesn't say "“A new clip” didn't reach Discord"

    @core @61/rehearsal-holds-posts
    Scenario: A rehearsal makes no clip and posts nothing, not even a test
      Given "A new clip" is on
      And I started a rehearsal
      When a clip is made by "my deck button"
      Then nothing is sent to Twitch
      And nothing is sent to Discord
      And the rehearsal lists 'a clip' as not sent
      When I press "Send a test"
      Then I am told "Nothing goes to Discord during a rehearsal. Try again once it has ended."
      And nothing is sent to Discord

    @core @show/no-recap-to-discord-in-a-rehearsal
    Scenario: I can't post a recap to Discord during a rehearsal, and am told why
      Given my recap is ready
      And I started a rehearsal
      When I post the recap to Discord
      Then I am told "Nothing goes to Discord while you rehearse. End the rehearsal first."
      And nothing is sent to Discord

    @core @show/real-recap-waits-for-the-rehearsal
    Scenario: The recap of a real stream waits for a rehearsal to end, for 10 minutes
      Given "The recap" is on
      When my stream has just ended
      And I start a rehearsal
      And the recap of my real stream is ready
      And 9 minutes pass
      And I end the rehearsal
      Then Discord has 1 post from me
      When my stream has just ended
      And I start a rehearsal
      And the recap of my real stream is ready
      And 11 minutes pass
      And I end the rehearsal
      Then Discord has 1 post from me
      And Activity has:
        | line                                                                                                      |
        | “The recap” wasn't posted to Discord: it waited more than 10 minutes, so it would have been out of date. |
